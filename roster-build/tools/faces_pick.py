"""Face (PGHE) and hair colour (PHCL) for every player the FBS build adds, calibrated on PHOENIX26's own choices.

PHOENIX26's faces are taken as right (Eric, 2026-11-29). Every matched player with a photo is a calibration pair:
his photo's measured skin (photo_raw.csv: CIELAB L, a, b, sclera and backdrop references) against the lightness of
the game face PHOENIX26 gave him (2026/faces/face_art.csv L, the scale refine_pick.py uses). Per photo source
(school site, ESPN) a linear model predicts the face lightness, plus a per-team offset (school photo days differ in
light and backdrop) from that team's own calibration players, shrunk towards 0 for small samples. Accuracy is
measured out of sample (5-fold by player) and written to faces/calibration.md.

For a new player: the prediction of each usable photo, averaged by the sources' accuracy; the face nearest that
lightness in his build group (face_plan.py build_for: large / medium / small), preferring a face not yet used on his
team. No usable photo: a lightness drawn (by player id) from his team's PHOENIX26 faces. Hair colour: the most common
PHCL PHOENIX26 gives that face.
Writes faces/face_pick.csv (player, tgid, pghe, phcl, pred_L, sources, how) and faces/calibration.md.
Usage: python -I fbs2026/tools/faces_pick.py
"""
import csv
import hashlib
import json
import math
import statistics
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np

FBS = Path(__file__).resolve().parent.parent
ROOT = FBS.parent
LINE_POS = {5, 6, 7, 8, 9, 10, 11, 12}
SKILL_POS = {3, 16, 1, 17, 18, 19, 20, 0}
TONES = ["light", "medium", "dark"]


def build_for(ppos, pwgt):
    lb = pwgt + 160
    if ppos in LINE_POS or lb >= 270:
        return "large"
    if ppos in SKILL_POS and lb < 205:
        return "small"
    return "medium"


def rd(p):
    return list(csv.DictReader(open(p, encoding="utf-8")))


def h(s):
    return int(hashlib.sha1(s.encode()).hexdigest()[:8], 16)


art = {int(r["pghe"]): float(r["L"]) for r in rd(ROOT / "2026" / "faces" / "face_art.csv") if r["L"]}
groups = {int(r["pghe"]): (r["tone"], r["build"]) for r in rd(ROOT / "2026" / "faces" / "face_groups.csv") if r["tone"] and r["build"]}
faces = [p for p in groups if p in art and p != 77]  # 77: listed light, drawn dark (refine_pick.py)
phx = {int(r["pgid"]): r for r in rd(FBS / "config" / "phx_play.csv")}
raw = {r["filename"]: r for r in rd(FBS / "faces" / "photo_raw.csv")}
man = rd(FBS / "photos" / "manifest.csv")
plan = json.load(open(FBS / "plan" / "plan.json", encoding="utf-8"))


def features(r):
    if not r or r["error"] or r["method"] == "center" or not r["L"]:
        return None
    L, a, b = float(r["L"]), float(r["a"]), float(r["b"])
    sc = float(r["sclera_L"]) if r["sclera_L"] and float(r["n_sclera"] or 0) >= 10 else math.nan
    bg = float(r["bg_L"]) if r["bg_L"] else math.nan
    return [L, a, b, sc, bg]


def design(f, med):
    L, a, b, sc, bg = f
    sc = med[3] if math.isnan(sc) else sc
    bg = med[4] if math.isnan(bg) else bg
    return [1.0, L, b, a, L * L / 100.0, sc, bg]


# ---- calibration set
calib = defaultdict(list)  # source -> [(player, tgid, feat, y)]
for m in man:
    if m["role"] != "calib" or m["status"] != "downloaded":
        continue
    f = features(raw.get(m["file"]))
    pr = phx.get(int(m["pgid"]))
    if f is None or pr is None or int(pr["pghe"]) not in art:
        continue
    calib[m["source"]].append((m["player"], int(m["tgid"]), f, art[int(pr["pghe"])]))

models = {}
report = ["# Face calibration (PHOENIX26 faces as truth)", ""]


def fit(rows):
    F = [r[2] for r in rows]
    med = [statistics.median([x[i] for x in F if not math.isnan(x[i])]) for i in range(5)]
    X = np.array([design(f, med) for f in F])
    y = np.array([r[3] for r in rows])
    coef, *_ = np.linalg.lstsq(X, y, rcond=None)
    res = y - X @ coef
    off = defaultdict(list)
    for r, e in zip(rows, res):
        off[r[1]].append(e)
    team = {t: (sum(v) / len(v)) * len(v) / (len(v) + 4) for t, v in off.items()}
    return {"coef": coef, "med": med, "team": team, "sd": float(np.std(res))}


def predict(mod, f, tgid):
    return float(np.array(design(f, mod["med"])) @ mod["coef"]) + mod["team"].get(tgid, 0.0)


def tone_of_L(L):
    # the tone of the nearest game face
    best = min(faces, key=lambda p: abs(art[p] - L))
    return groups[best][0]


for src, rows in calib.items():
    # out-of-sample check: 5 folds by player
    errs, agree, n = [], 0, 0
    conf = Counter()
    for k in range(5):
        test = [r for r in rows if h(r[0]) % 5 == k]
        train = [r for r in rows if h(r[0]) % 5 != k]
        mod = fit(train)
        for r in test:
            p = predict(mod, r[2], r[1])
            errs.append(abs(p - r[3]))
            t_true, t_pred = tone_of_L(r[3]), tone_of_L(p)
            conf[(t_true, t_pred)] += 1
            agree += t_true == t_pred
            n += 1
    models[src] = fit(rows)
    models[src]["mae"] = statistics.mean(errs)
    far = sum(v for (a, b), v in conf.items() if {a, b} == {"light", "dark"})
    report += [f"## source: {src}", f"- calibration players: {len(rows)}, residual sd {models[src]['sd']:.2f} L",
               f"- out of sample: mean abs error {statistics.mean(errs):.2f} L; same tone as PHOENIX26 {agree / n:.1%}; light<->dark swaps {far / n:.1%}",
               "- confusion (PHOENIX26 tone -> predicted tone): " + ", ".join(f"{a}->{b} {conf[(a, b)]}" for a in TONES for b in TONES), ""]

# ---- picks for the added players
photos = defaultdict(dict)  # player -> source -> feat
for m in man:
    if m["role"] == "add" and m["status"] == "downloaded":
        f = features(raw.get(m["file"]))
        if f is not None:
            photos[m["player"]][m["source"]] = f
team_L = defaultdict(list)
team_used = defaultdict(Counter)
for r in phx.values():
    p = int(r["pghe"])
    if p in art:
        team_L[int(r["tgid"])].append(art[p])
    team_used[int(r["tgid"])][p] += 1
phcl_by_face = defaultdict(Counter)
phcl_by_tone = defaultdict(Counter)
for r in phx.values():
    p = int(r["pghe"])
    phcl_by_face[p][int(r["phcl"])] += 1
    if p in groups:
        phcl_by_tone[groups[p][0]][int(r["phcl"])] += 1

# the visual review (review_sheets.py / review_answers.py) decides where it has an answer: the five-step scale's
# targets on the face-art lightness scale and the face groups allowed for it (tools/src/faces/refine_pick.py TONE5)
TONE5 = {"VL": (82.0, ("light",)), "L": (79.0, ("light",)), "M": (69.0, ("medium",)), "B": (61.5, ("medium", "dark")), "D": (53.5, ("dark",))}
labels = {}
lab_file = FBS / "faces" / "review_labels.csv"
if lab_file.exists():
    for r in rd(lab_file):
        labels[r["player_id"]] = r
    qa = [r for r in labels.values() if r["kind"] == "qa" and r["tone5"] in TONE5 and r["pgid"] and int(r["pgid"]) in phx and int(phx[int(r["pgid"])]["pghe"]) in groups]
    if qa:
        ok = sum(1 for r in qa if groups[int(phx[int(r["pgid"])]["pghe"])][0] in TONE5[r["tone5"]][1])
        far = sum(1 for r in qa if (r["tone5"] in ("VL", "L") and groups[int(phx[int(r["pgid"])]["pghe"])][0] == "dark") or (r["tone5"] in ("B", "D") and groups[int(phx[int(r["pgid"])]["pghe"])][0] == "light"))
        report += ["## visual review vs PHOENIX26 (blind QA cells: matched players)", f"- {len(qa)} QA players: review agrees with PHOENIX26's face group {ok / len(qa):.0%}; light<->dark disagreements {far} ({far / len(qa):.1%})", ""]
out, how = [], Counter()
for a in plan["adds"]:
    t = a["tgid"]
    preds, srcs = [], []
    for src, f in photos.get(a["player"], {}).items():
        mod = models[src]
        preds.append((predict(mod, f, t), 1.0 / (mod["mae"] ** 2)))
        srcs.append(src)
    if preds:
        L = sum(p * w for p, w in preds) / sum(w for _, w in preds)
        kind = "photo:" + "+".join(sorted(srcs))
        if len(preds) == 2 and abs(preds[0][0] - preds[1][0]) > 12:
            kind += ":disagree"
    else:
        tl = sorted(team_L[t])
        L = tl[h(a["player"]) % len(tl)]
        kind = "team_draw"
    allowed = None
    lab = labels.get(a["player"])
    if lab and lab["tone5"] in TONE5:
        L, allowed = TONE5[lab["tone5"]]
        kind = f"review:{lab['tone5']}"
    how[kind.split(":")[0] + (":disagree" if kind.endswith("disagree") else "")] += 1
    build = build_for(a["ppos"], a["pwgt"])
    cands = [p for p in faces if groups[p][1] == build and (allowed is None or groups[p][0] in allowed)] or [p for p in faces if allowed is None or groups[p][0] in allowed] or faces
    pick = min(cands, key=lambda p: (abs(art[p] - L) + 1.5 * team_used[t][p], h(a["player"] + str(p))))
    team_used[t][pick] += 1
    hc = phcl_by_face[pick].most_common(1)[0][0] if phcl_by_face[pick] else phcl_by_tone[groups[pick][0]].most_common(1)[0][0]
    out.append({"player": a["player"], "tgid": t, "team": a["team"], "name": f"{a['first']} {a['last']}", "ppos": a["ppos"], "build": build,
                "pghe": pick, "phcl": hc, "pred_L": f"{L:.1f}", "face_L": f"{art[pick]:.1f}", "tone": groups[pick][0], "how": kind})

with open(FBS / "faces" / "face_pick.csv", "w", newline="", encoding="utf-8") as fh:
    w = csv.DictWriter(fh, fieldnames=list(out[0].keys()))
    w.writeheader()
    w.writerows(out)
tones = Counter(o["tone"] for o in out)
phx_tones = Counter(groups[int(r["pghe"])][0] for r in phx.values() if int(r["pghe"]) in groups)
report += ["## added players", f"- {len(out)} picks; how: {dict(how)}",
           f"- tones of the picks: {dict(tones)} ({', '.join(f'{k} {v / len(out):.0%}' for k, v in tones.items())})",
           f"- PHOENIX26's own tones: {', '.join(f'{k} {v / sum(phx_tones.values()):.0%}' for k, v in phx_tones.items())}"]
(FBS / "faces" / "calibration.md").write_text("\n".join(report) + "\n", encoding="utf-8")
print("\n".join(report))
