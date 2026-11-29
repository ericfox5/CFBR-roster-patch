# Face review: reviewer brief

Goal: a football video game gives every player one of 246 stock faces. We are matching each real player's **skin tone**
to the right stock face. You look at review sheets (PNG images) and record, for every player on the sheet, the tone
you see in his photo. Accuracy matters more than speed. Judge the photo, not the name, team or hairstyle.

## What a sheet shows

24 numbered cells (fewer on a team's last sheet). In each cell, left to right:
1. the school's roster photo (may say "no school photo"),
2. ESPN's photo of the same player, a different photo shoot (may say "no ESPN photo"),
(no game face or automatic reading is shown)

The top strip is the legend: five game faces for the five answers.

## The scale (answer with one code per player)

- `VL` very light: pale, fair skin; typically very fair white players (often red or blond hair, freckles).
- `L` light: ordinary white / light skin, including lightly tanned.
- `M` medium / tan: olive, tan or light-brown skin. Many Hispanic, Polynesian, Middle Eastern, South Asian and
  mixed-heritage players, and the lightest-skinned Black players.
- `B` brown: clearly brown skin, medium-brown.
- `D` dark: dark brown to very dark skin.
- `X` no usable photo: both photos missing, a logo / silhouette / placeholder, or the face cannot be seen.

How to decide:
- Use both photos when there are two. Lighting differs between shoots: a dark backdrop with flash (typical ESPN photo)
  makes skin look lighter and shinier; a dim school photo makes it look darker. Judge the skin itself on the cheeks and
  forehead, away from highlights and shadows, and settle between the two photos.
- When the two photos clearly show different people, use the school photo and add nothing else.
- Compare with the other players on the same sheet: one team's school photos share one lighting set-up, so the order
  from lighter to darker inside a sheet is reliable even when the exposure is off.
- Between two neighbouring steps, pick the one nearer the cheeks' true colour; do not default to the middle.
- The one mistake to avoid above all: calling a brown or dark-skinned player `L`/`VL`, or a white player `B`/`D`.

Facial hair (optional third letter, from the photos): `n` none / clean shaven, `s` some (stubble, moustache, goatee,
thin chin strap), `b` full beard. Leave it off if you cannot tell.

## Recording a sheet

Work from the roster pipeline folder (the one holding `fbs2026`). For each sheet `<name>.png` in the folder you are given:

1. Read the image with the Read tool. Look at every cell.
2. Record all cells in one command (Bash tool, Git Bash syntax), for example for a 24-cell sheet:

   `python -I fbs2026/tools/review_answers.py "fbs2026/faces/review/sheets/<name>.csv" "1Ls 2Lb 3Mn 4Ms 5Dn 6Bs 7B 8X ... 24Db"`

   Every cell number on the sheet must appear exactly once. The command prints a one-line confirmation; if it prints an
3. Go on to the next sheet. Do not skip a sheet; do not answer a sheet without reading its image.

Do not edit any other file, do not run any other script, and do not change the roster. When all your sheets are
recorded, reply with: how many sheets and players you recorded, how many of each tone, and the names of any players
you were truly unsure about (team, name, the two tones you were between).
