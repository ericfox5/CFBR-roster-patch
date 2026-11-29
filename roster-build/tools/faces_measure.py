"""Measure skin tone in every FBS photo with the FCS pipeline's own measurement (tools/src/faces/photo_tones.py
measure_one: face detection, cheek / forehead patches, CIELAB medians, sclera and backdrop references).
Reads fbs2026/photos/manifest.csv, writes fbs2026/faces/photo_raw.csv.
Usage: python -I fbs2026/tools/faces_measure.py --cv-dir <opencv 4.x dir> [--workers 8]
"""
import argparse
import csv
import multiprocessing as mp
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
FBS = HERE.parent
sys.path.insert(0, str(FBS.parent / "tools" / "src" / "faces"))
import photo_tones as pt  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cv-dir", required=True)
    ap.add_argument("--workers", type=int, default=8)
    a = ap.parse_args()
    man = list(csv.DictReader(open(FBS / "photos" / "manifest.csv", encoding="utf-8")))
    jobs = []
    for r in man:
        if r["status"] != "downloaded":
            continue
        # measure_one opens fc.PHOTO_DIR / filename: an absolute filename replaces the base directory
        jobs.append((str(FBS / "photos" / "img" / r["file"]), r["team"], r["full_name"]))
    print(f"measuring {len(jobs)} photos with {a.workers} workers", flush=True)
    t0 = time.time()
    out = []
    with mp.get_context("spawn").Pool(a.workers, initializer=pt._init_worker, initargs=(a.cv_dir,)) as pool:
        for i, row in enumerate(pool.imap_unordered(pt.measure_one, jobs, chunksize=16), 1):
            row["filename"] = Path(row["filename"]).name
            out.append(row)
            if i % 1000 == 0:
                print(f"  {i}/{len(jobs)} {time.time() - t0:.0f}s", flush=True)
    (FBS / "faces").mkdir(exist_ok=True)
    with open(FBS / "faces" / "photo_raw.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=pt.RAW_FIELDS)
        w.writeheader()
        w.writerows(sorted(out, key=lambda r: r["filename"]))
    meth = {}
    for r in out:
        meth[r["method"]] = meth.get(r["method"], 0) + 1
    print(f"wrote faces/photo_raw.csv ({len(out)} rows) in {time.time() - t0:.0f}s; methods {meth}; errors {sum(1 for r in out if r['error'])}")


if __name__ == "__main__":
    main()
