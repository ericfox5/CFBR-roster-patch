#!/bin/bash
# Rebuilds the PHOENIX26 90-man FBS save (Git Bash), then the installer exe. See fbs2026/README.md.
#   REFETCH=1 bash rebuild-fbs.sh   also refetches every roster page, ESPN rosters/coaches, polls and photos
set -e
R="${ROSTERS_DIR:?set ROSTERS_DIR to the roster pipeline folder (holds tools/src and fbs2026)}"; T="$R/fbs2026/tools"; P="${PROJECT_DIR:?set PROJECT_DIR to a fcs-mod-companion checkout}"
cd "$P"
if [ "${REFETCH:-0}" = "1" ]; then
  npx tsx "$T/preflight.ts"
  npx tsx "$T/espn.ts" --refresh
  npx tsx "$T/ranks.ts" --refresh
fi
npx tsx "$T/extract.ts"
npx tsx "$T/plan.ts"
npx tsx "$T/photos.ts"
# faces: new players without a review label need sheets (review_sheets.py) and answers (review_answers.py) first
(cd "$R" && python -I fbs2026/tools/faces_pick.py)
npx tsx "$T/write.ts"
node installer/build-phoenix.mjs
