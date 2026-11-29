"""Review sheets for the faces of the players the FBS build adds (the FCS visual review, tools/src/faces/README.md
2026-11-18, same brief and five-step scale). One sheet per team (a team's school photos share one lighting set-up),
each cell: school photo | ESPN photo, no game face and no automatic reading. Plus QA sheets of matched players whose
PHOENIX26 face is known, mixed in blind, to measure the review against PHOENIX26.
Writes fbs2026/faces/review/sheets/<nnn>_<team>.png + .csv
Usage: python -I fbs2026/tools/review_sheets.py
"""
import csv
import hashlib
import json
import sys
from collections import defaultdict
from pathlib import Path

FBS = Path(__file__).resolve().parent.parent
ROOT = FBS.parent
sys.path.insert(0, str(ROOT / "tools" / "src" / "faces"))
import review_queue as rq  # noqa: E402  (font, fit, head_crop, LEGEND)
from PIL import Image, ImageDraw  # noqa: E402

IMG = FBS / "photos" / "img"
OUT = FBS / "faces" / "review" / "sheets"
FACES = Path(json.loads((Path.home() / ".ncaa-bridge" / "config.json").read_text(encoding="utf-8"))["facesDir"])


def rd(p):
    return list(csv.DictReader(open(p, encoding="utf-8")))


def h(s):
    return int(hashlib.sha1(s.encode()).hexdigest()[:8], 16)


def sheet(rows, title, out):
    cols, cw, ch, top = 4, 310, 214, 150
    lines = (len(rows) + cols - 1) // cols
    im = Image.new("RGB", (cols * cw, top + lines * ch), (32, 32, 36))
    d = ImageDraw.Draw(im)
    f12, f14, f18 = rq.font(12), rq.font(14), rq.font(18)
    d.text((8, 4), title, fill=(255, 255, 255), font=f18)
    for i, (lab, pghe) in enumerate(rq.LEGEND):
        x = 8 + i * 190
        p = FACES / f"face_{pghe}.png"
        if p.exists():
            im.paste(Image.open(p).convert("RGB").resize((92, 106)), (x, 30))
        d.text((x + 98, 70), lab, fill=(255, 220, 120), font=f14)
    for i, r in enumerate(rows):
        x, y = (i % cols) * cw, top + (i // cols) * ch
        d.rectangle((x + 1, y + 1, x + cw - 2, y + ch - 2), outline=(70, 70, 76))
        for k, f in enumerate((r["school"], r["espn"])):
            px = x + 4 + k * 150
            src = IMG / f if f else None
            if src and src.exists():
                try:
                    im.paste(rq.fit(rq.head_crop(Image.open(src).convert("RGB")), 144, 168), (px, y + 22))
                    continue
                except Exception as e:  # noqa: BLE001
                    d.text((px + 4, y + 90), f"photo error: {type(e).__name__}", fill=(255, 120, 120), font=f12)
            d.text((px + 20, y + 95), "no school photo" if k == 0 else "no ESPN photo", fill=(150, 110, 110), font=f12)
        d.text((x + 6, y + 3), f"{i + 1}", fill=(255, 255, 0), font=f18)
        d.text((x + 34, y + 5), r["full_name"][:30], fill=(255, 255, 255), font=f14)
    out.parent.mkdir(parents=True, exist_ok=True)
    im.save(out, optimize=True)
    with open(out.with_suffix(".csv"), "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=["cell", "player_id", "team", "full_name", "kind", "pgid"])
        w.writeheader()
        for i, r in enumerate(rows):
            w.writerow({"cell": i + 1, "player_id": r["player"], "team": r["team"], "full_name": r["full_name"], "kind": r["kind"], "pgid": r["pgid"]})


man = rd(FBS / "photos" / "manifest.csv")
files = defaultdict(dict)
meta = {}
for m in man:
    if m["status"] == "downloaded":
        files[m["player"]][m["source"]] = m["file"]
    meta[m["player"]] = m
plan = json.load(open(FBS / "plan" / "plan.json", encoding="utf-8"))
by_team = defaultdict(list)
for a in plan["adds"]:
    f = files.get(a["player"], {})
    by_team[a["tgid"]].append({"player": a["player"], "team": a["team"], "full_name": a["fullName"], "school": f.get("school", ""), "espn": f.get("espn", ""), "kind": "add", "pgid": ""})
# QA: two matched players per team with both photos, blind, appended to the team's sheet
calib = defaultdict(list)
for p, m in meta.items():
    if m["role"] == "calib" and files[p].get("school") and files[p].get("espn"):
        calib[int(m["tgid"])].append({"player": p, "team": m["team"], "full_name": m["full_name"], "school": files[p]["school"], "espn": files[p]["espn"], "kind": "qa", "pgid": m["pgid"]})
n = 0
for k, t in enumerate(sorted(by_team)):
    rows = by_team[t] + sorted(calib[t], key=lambda r: h(r["player"]))[: max(0, min(3, 24 - len(by_team[t])))]
    rows.sort(key=lambda r: h(r["player"] + "order"))  # QA cells not at the end
    for s in range(0, len(rows), 24):
        part = rows[s:s + 24]
        name = f"{k + 1:03d}_{rq.re.sub('[^A-Za-z0-9]+', '_', part[0]['team'])}" + (f"_{s // 24 + 1}" if len(rows) > 24 else "")
        sheet(part, f"{part[0]['team']}  ({len(part)} players)", OUT / f"{name}.png")
        n += 1
print(f"{n} sheets -> {OUT}")
