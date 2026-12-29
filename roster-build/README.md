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

## 1.0.1: duplicate players (`dedup/`)
A duplicate scan of the 1.0.0 roster found 52 players listed twice on 41 teams: 49 PHOENIX26 players the build did not
match to their 2026 roster entry (nicknames, spellings and surname parts, e.g. Joker / Jahiem Johnson, Nick Grande /
Nick Del Grande) and so added a second time, and three extra copies of Air Force's Emmanuel Andrews already in PHOENIX26.
The PHOENIX26 row stays exactly as it was. The other copy's spot becomes a new player at the same position and class,
with the same overall (six are 1-4 points off: the nearest PHOENIX26 overall at that position): ratings and build from a
PHOENIX26 player at that position on another team, as for the other new players; size, face and hometown from his new
team-mates; a name made from two different 2026 roster names. Nothing else in the save changes, so the depth charts,
team sizes and position counts are as in 1.0.0.

| file | does |
|---|---|
| `duplicates.tsv` | the 52 cases: the row kept, the row replaced, why the two are one player, the 2026 roster page |
| `export.mts` | 1.0.0 save -> `play.tsv`, `team.tsv` |
| `gen_plan.py` | the new players -> `plan.json`, `changes.tsv` (needs the pipeline's `fbs2026` and `2026` folders, `ROSTERS_DIR`) |
| `pass.mts` | writes `plan.json` into the save; stops if any cell outside those 52 rows would change |
| `changes.tsv` | every replaced player: before, after, and where each value came from |
