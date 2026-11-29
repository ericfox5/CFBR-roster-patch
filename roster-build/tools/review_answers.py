"""Record one FBS review sheet's answers in fbs2026/faces/review_labels.csv (same answer format as the FCS review).

  python -I fbs2026/tools/review_answers.py fbs2026/faces/review/sheets/<name>.csv "1Ln 2Ms 3X 4D 5VLn ..."

Cell number + tone (VL, L, M, B, D, or X = no usable photo) + optional facial hair (n, s, b). Every cell must be
answered once. Several reviewers may record at the same time (one writer at a time through a lock file).
"""
import argparse
import csv
import os
import re
import time
from pathlib import Path

FBS = Path(__file__).resolve().parent.parent
LABELS = FBS / "faces" / "review_labels.csv"
FIELDS = ["player_id", "team", "full_name", "kind", "pgid", "tone5", "facial_hair", "sheet", "reviewed"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("sheet")
    ap.add_argument("answers")
    a = ap.parse_args()
    cells = list(csv.DictReader(open(a.sheet, encoding="utf-8")))
    got = {}
    for tok in a.answers.split():
        m = re.fullmatch(r"(\d+)(VL|L|M|B|D|X)([nsb])?", tok)
        if not m:
            raise SystemExit(f"cannot read answer {tok!r}")
        if int(m.group(1)) in got:
            raise SystemExit(f"cell {m.group(1)} answered twice")
        got[int(m.group(1))] = (m.group(2), m.group(3) or "")
    want = {int(c["cell"]) for c in cells}
    if set(got) != want:
        raise SystemExit(f"sheet has cells {min(want)}-{max(want)}; missing {sorted(want - set(got))}, unknown {sorted(set(got) - want)}")
    lock = str(LABELS) + ".lock"
    for _ in range(600):
        try:
            os.close(os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY))
            break
        except FileExistsError:
            if time.time() - os.path.getmtime(lock) > 60:
                os.remove(lock)
            time.sleep(0.2)
    else:
        raise SystemExit("could not get the labels lock; run the command again")
    try:
        rows = list(csv.DictReader(open(LABELS, encoding="utf-8"))) if LABELS.exists() else []
        sheet = Path(a.sheet).stem
        rows = [r for r in rows if r["sheet"] != sheet]
        for c in cells:
            tone, hair = got[int(c["cell"])]
            rows.append({"player_id": c["player_id"], "team": c["team"], "full_name": c["full_name"], "kind": c["kind"], "pgid": c["pgid"],
                         "tone5": tone, "facial_hair": hair, "sheet": sheet, "reviewed": time.strftime("%Y-%m-%d %H:%M")})
        with open(LABELS, "w", newline="", encoding="utf-8") as fh:
            w = csv.DictWriter(fh, fieldnames=FIELDS)
            w.writeheader()
            w.writerows(rows)
    finally:
        try:
            os.remove(lock)
        except OSError:
            pass
    tally = {}
    for t, _ in got.values():
        tally[t] = tally.get(t, 0) + 1
    print(f"recorded {sheet}: {len(cells)} cells {tally}")


if __name__ == "__main__":
    main()
