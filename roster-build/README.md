# PHOENIX26 90-man FBS build (2026-11-29)

PHOENIX26 (69 per team, a CFBR roster) grown to 90 per team, "light refresh":
- matched PHOENIX26 players (by name, per team): only jersey number (incl. #0), class and an added redshirt change;
  ratings, face, gear, depth chart and captains stay as PHOENIX26 has them;
- the free rows take each team's best unmatched 2026 players by a position quota scaled from PHOENIX26's own mix, only
  at positions the team already uses; their overall sits below the team's existing players at the position
  (between PHOENIX26's 5th percentile and median there) and their ratings, POVR, PIMP, tendency and body shape are
  copied from a PHOENIX26 player at that position with that overall and a similar build;
- faces of the new players: visual review (one sheet per team, `faces/review`), mapped to faces like refine_pick.py;
- head coaches from ESPN (interims where the coach is out), polls: AP / Coaches Week 14 then FPI.

Output: `fbs2026/out/BLUS31159-ROSTER-PHX26-90` (stride 100, 0x1c0000 bytes: needs the 100-player patches). Copy it to
`private/roster/` of this repo and run `npm run build` for the installer.

These tools are a record of how the roster was made. They run inside the FCS2026 roster pipeline (not public: they
import its `tools/src` modules and the roster scraper's extractor), from a `fbs2026` folder in that pipeline, with
`ROSTERS_DIR` and `PROJECT_DIR` set for `rebuild-fbs.sh`.

## Steps (`rebuild-fbs.sh`)
| tool | does |
|---|---|
| `tools/preflight.ts` | fetches every school's roster page (`config/fbs_hosts.csv`), runs the actor's extractor, keeps the html in `scrape/pages` |
| `tools/espn.ts` | ESPN team ids (`config/espn_teams.json`), rosters, head coaches |
| `tools/extract.ts` | raw rows (Arkansas and Utah State from ESPN), ESPN photo / class / position fill-ins, FCS `normalizeRows` |
| `tools/plan.ts` | matching, adds, targets, donors -> `plan/` |
| `tools/photos.ts`, `faces_measure.py` | headshots, skin measurement (only for `faces_pick.py`'s fallback) |
| `tools/review_sheets.py`, `review_answers.py` | review sheets and recording (brief: `faces/review/REVIEWER_BRIEF.md`) |
| `tools/faces_pick.py` | face + hair colour per new player -> `faces/face_pick.csv`, `faces/calibration.md` |
| `tools/ranks.ts` | `polls/team_ranks.csv` |
| `tools/write.ts` | the save; fails if any existing row changes beyond PJEN / PYEA / PRSD |

No Apify run was needed: plain fetches read all 126 sites. The actor got a WMT (Nuxt) adapter
(`actor/src/adapters/wmt.js`) for the ~30 FBS schools on that platform; it is not pushed to the Apify actor.

## Findings
- PHOENIX26's faces disagree with the photos more than expected: on 361 blind-reviewed matched players, 20% were
  light vs dark the other way round, and 906 players carry face 1 (a default). Existing faces were left alone.
- Navy (35%) and Utah State (46%) match fewest PHOENIX26 players.
- CFBR V21's EBOOT.BIN and PARAM.SFO are byte-identical to the stock 1.02 update: every patch applies on CFBR.
