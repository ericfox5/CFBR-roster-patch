# CFBR roster patch: PHOENIX26, 90-man FBS rosters

A one-click installer for **NCAA Football 14 with College Football Revamped (CFBR)** on the RPCS3 emulator. It adds:

- **The PHOENIX26 roster grown to 90 players per team.** All 126 FBS teams. The players PHOENIX26 already had keep
  their ratings, faces and gear; their jersey numbers and class years are updated to the 2026 school rosters. Each
  team gets about 21 more real players from its 2026 roster as depth, rated below the players already there.
- **Up-to-date head coaches and polls:** the AP and Coaches polls of 29 November 2026 (Week 14), and interim head
  coaches where a coach was let go during the season.
- **Game patches:** 90-man rosters, jersey **#0**, any jersey number (0-99) in Create-a-Player and Edit Player, and two
  crash fixes the 90-man rosters need.

Fan project. Not affiliated with EA, the NCAA, the schools, or the CFBR team.

## Credits

- **PHOENIX26 roster:** Nix (`@sonphoenix` on Discord). This patch is built on that roster; all credit for the base
  roster, its ratings and its look goes to Nix.
- **College Football Revamped:** the CFBR team. You need CFBR installed; this patch does not include it.
- **Game patches:** from the [FCS mod companion](https://github.com/ericfox5/fcs-mod-companion).
- **2026 rosters:** the schools' own roster pages; ESPN for a few teams, photos, coaches and polls.

## What you need

- RPCS3 with NCAA Football 14 (BLUS31159) and its **01.02 update**.
- College Football Revamped installed in that RPCS3. (The CFBR installer puts the 01.02 update in place too.)

## Install

1. Download `PHOENIX26-90.exe` from the [latest release](https://github.com/ericfox5/CFBR-roster-patch/releases/latest).
2. Close RPCS3.
3. Run `PHOENIX26-90.exe`. Windows may warn that it is from an unknown publisher (it is not code-signed):
   choose **More info > Run anyway**.
4. It lists the RPCS3 folders it found that have NCAA Football 14, marking the one with CFBR. Type its number and
   press Enter. If yours is not listed, choose the last option and pick your RPCS3 folder (the one with `rpcs3.exe`).
5. Press Enter to install.
6. Start the game, then **Rosters > Load Roster > ROSTER-PHX26-90**. Start a new dynasty from this roster.

**Important:** while the 90-man patches are on, roster saves and dynasties made without them (including CFBR's own
rosters and older dynasties) will not load correctly. To use those again, turn the patches off (below).

## Undo

Run `PHOENIX26-90.exe undo` from a Command Prompt in the folder with the exe. It turns the patches off and puts back
the game files it changed. The roster save stays in your saves.

`PHOENIX26-90.exe status` shows what is installed.

## What the installer changes

Everything it changes is backed up first.

| What | Where | Backup |
|---|---|---|
| The patches, turned on for NCAA Football 14 | `patches\imported_patch.yml`, `config\patch_config.yml` in your RPCS3 folder | a `.bak-<date>` copy next to each file |
| The generic opponents' stored rosters, switched to the 90-man layout | the game's `qkl_boot.ast` / `qkl_fe2ig.ast` | `%LOCALAPPDATA%\phoenix26-90\backups` |
| The roster save | `dev_hdd0\home\00000001\savedata\BLUS31159-ROSTER-PHX26-90` | an older copy goes to `%LOCALAPPDATA%\phoenix26-90\backups` |

Checking the download: each release lists the exe's SHA-256. In PowerShell: `Get-FileHash PHOENIX26-90.exe -Algorithm SHA256`.

## Building it yourself

Needs Node.js 20 or newer.

```
npm install
npm run build
```

The build reads two files that are not in this repository: the roster save in `private/roster/BLUS31159-ROSTER-PHX26-90/`
and the RPCS3 patch file `private/rpcs3-patches.yml`. It writes `dist/PHOENIX26-90.exe`.

- `src/main.ts`: the installer.
- `src/lib/`: the save-database reader/writer, the generic-roster update and the RPCS3 patch-file handling, shared with
  the FCS mod companion.
- `roster-build/`: the tools that made the roster, with notes on how (`roster-build/README.md`).
