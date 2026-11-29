// PHOENIX26-90.exe: installs the PHOENIX26 90-man FBS roster and the game patches it needs into an RPCS3 install of
// NCAA Football 14 with College Football Revamped (CFBR). The user only picks the game; everything else is automatic.
// Built by build.mjs (Node SEA). src/lib holds the parts it shares with the FCS mod companion (ericfox5/fcs-mod-companion):
// the save-database codec, the generic rosters' re-key in the game archives and the RPCS3 patch-file merging.
//
//   PHOENIX26-90.exe                 install (asks which RPCS3 / game, one confirmation)
//   PHOENIX26-90.exe install [--rpcs3 DIR] [--yes]
//   PHOENIX26-90.exe undo    [--rpcs3 DIR] [--yes]   (turns the patches off, puts the game archives back; the roster stays)
//   PHOENIX26-90.exe status  [--rpcs3 DIR]
//
// What install changes, each backed up first:
//   patches/imported_patch.yml + config/patch_config.yml   the patch entries below, enabled for BLUS31159 01.00/01.02
//   the game's qkl_boot.ast / qkl_fe2ig.ast                the generic teams' stored rosters re-keyed to 100-player ids
//   dev_hdd0/home/00000001/savedata/BLUS31159-ROSTER-PHX26-90   the roster save
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline/promises';
import { spawnSync } from './lib/system.js';
import payload from '../generated/payload.json';
import { findStdaCopies, gameArchives, newStdaBackupDir, rekeyStdaArchive, restoreStda, rpcs3RunningOver } from './lib/stda.js';
import { enablePatchEntries, isPatchEnabled, mergePatchEntries, patchEntryState, removePatchEntry, type PatchEntry } from './lib/patch-files.js';

interface Payload { version: string; builtAt: string; ppuHash: string; patches: { name: string; block: string; words: number }[]; roster: { dir: string; files: Record<string, string>; note: string } }
const P = payload as Payload;
const GAME = 'BLUS31159';
const TITLE = `PHOENIX26 90-man roster installer ${P.version}`;
const args = process.argv.slice(2);
const flags = new Map<string, string>(); const words: string[] = [];
for (let i = 0; i < args.length; i++) { const a = args[i]!; if (a.startsWith('--')) { const v = args[i + 1] && !args[i + 1]!.startsWith('--') ? args[++i]! : 'true'; flags.set(a.slice(2), v); } else words.push(a); }
const YES = flags.get('yes') === 'true';
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY });
let closed = false; rl.once('close', () => { closed = true; });
const question = async (q: string): Promise<string> => { if (closed) throw new Error('no more input: run this in a console window, or pass --yes and --rpcs3'); return rl.question(q); };
const confirm = async (q: string, def = true): Promise<boolean> => { if (YES) return def; const a = (await question(`${q} ${def ? '[Y/n]' : '[y/N]'}: `)).trim().toLowerCase(); return a ? a.startsWith('y') : def; };
const say = (s = '') => console.log(s);
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const STATE_DIR = path.join(process.env.LOCALAPPDATA || os.homedir(), 'phoenix26-90');
const STATE = path.join(STATE_DIR, 'state.json');
interface State { installs: Record<string, { stdaBackups: string[]; installedAt: string; version: string }> }
const loadState = (): State => { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return { installs: {} }; } };
const saveState = (s: State) => { fs.mkdirSync(STATE_DIR, { recursive: true }); fs.writeFileSync(STATE, JSON.stringify(s, null, 1)); };

// ---- the game: an RPCS3 folder with NCAA Football 14 in it --------------------------------------------------------
const isRpcs3Dir = (d: string) => !!d && fs.existsSync(path.join(d, 'rpcs3.exe')) && fs.existsSync(path.join(d, 'dev_hdd0'));
interface Game { rpcs3: string; update: string | null; cfbr: string[]; fcsMod: boolean; archives: number }
// PARAM.SFO (PSF): one string value
function sfoString(file: string, key: string): string | null {
  try {
    const b = fs.readFileSync(file); if (b.readUInt32BE(0) !== 0x00505346) return null;
    const keyStart = b.readUInt32LE(8), dataStart = b.readUInt32LE(12), n = b.readUInt32LE(16);
    for (let i = 0; i < n; i++) {
      const e = 20 + i * 16; const ko = b.readUInt16LE(e), len = b.readUInt32LE(e + 4), off = b.readUInt32LE(e + 12);
      let k = keyStart + ko, name = ''; while (b[k] !== 0 && k < b.length) name += String.fromCharCode(b[k++]!);
      if (name === key) return b.subarray(dataStart + off, dataStart + off + len).toString('utf8').replace(/\0+$/, '');
    }
  } catch { /* no file */ }
  return null;
}
const gameDir = (rpcs3: string) => path.join(rpcs3, 'dev_hdd0', 'game', GAME);
function describe(rpcs3: string): Game | null {
  const archives = gameArchives(rpcs3);
  const update = sfoString(path.join(gameDir(rpcs3), 'PARAM.SFO'), 'APP_VER');
  if (!archives.length && !update) return null;
  const dlc = path.join(gameDir(rpcs3), 'USRDIR', 'DLC');
  let folders: string[] = []; try { folders = fs.readdirSync(dlc); } catch { /* no DLC */ }
  return { rpcs3, update, cfbr: folders.filter((f) => /^CFBR/i.test(f)), fcsMod: folders.some((f) => /^FCS_DLC_/i.test(f)), archives: archives.length };
}
function findRpcs3(): string[] {
  const found = new Set<string>();
  const add = (d: string) => { if (isRpcs3Dir(d)) found.add(path.resolve(d)); };
  let d = path.dirname(process.execPath); for (let i = 0; i < 4; i++) { add(d); d = path.dirname(d); }
  const home = os.homedir();
  const roots = [home, path.join(home, 'Desktop'), path.join(home, 'Downloads'), path.join(home, 'Documents'), path.join(home, 'OneDrive', 'Desktop'), path.join(home, 'OneDrive', 'Documents'), 'C:\\', 'D:\\', 'E:\\', 'C:\\Games', 'D:\\Games', 'C:\\Program Files', 'C:\\Emulators', 'D:\\Emulators'];
  const look = (dir: string, depth: number) => {
    if (depth < 0) return;
    let ents: fs.Dirent[] = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) { if (!e.isDirectory() || /^(\$|Windows$|ProgramData$|node_modules$|AppData$)/i.test(e.name)) continue; const p = path.join(dir, e.name); if (/rpcs3/i.test(e.name)) add(p); if (depth > 0) look(p, depth - 1); }
  };
  for (const r of roots) look(r, 2);
  return [...found];
}
// Windows folder picker (no typing): returns '' when cancelled
function pickFolder(): string {
  const ps = "Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = 'Select your RPCS3 folder (the one with rpcs3.exe)'; if ($d.ShowDialog() -eq 'OK') { $d.SelectedPath }";
  try { const r = spawnSync('powershell', ['-NoProfile', '-STA', '-Command', ps], { encoding: 'utf8', windowsHide: false }); return String(r.stdout ?? '').trim(); } catch { return ''; }
}
const label = (g: Game) => `${g.rpcs3}\n       NCAA Football 14${g.update ? `, update ${g.update}` : ', NO update installed'}${g.cfbr.length ? `, College Football Revamped (${g.cfbr.length} CFBR folder${g.cfbr.length > 1 ? 's' : ''})` : ', CFBR not found'}${g.fcsMod ? ', FCS mod folders present' : ''}`;
async function chooseGame(): Promise<Game> {
  const given = flags.get('rpcs3');
  if (given && given !== 'true') { const g = isRpcs3Dir(given) ? describe(path.resolve(given)) : null; if (g) return g; throw new Error(`no RPCS3 with NCAA Football 14 at ${given}`); }
  const games = findRpcs3().map(describe).filter((g): g is Game => g !== null).sort((a, b) => b.cfbr.length - a.cfbr.length);
  if (games.length) {
    say('NCAA Football 14 found in:');
    games.forEach((g, i) => say(`  ${i + 1}. ${label(g)}`));
    say(`  ${games.length + 1}. somewhere else (pick the folder)`);
    if (YES && games.length === 1) return games[0]!;
    for (;;) {
      const a = (await question(`Which one? [1]: `)).trim() || '1'; const n = Number(a);
      if (n >= 1 && n <= games.length) return games[n - 1]!;
      if (n === games.length + 1) break;
    }
  } else say('No RPCS3 with NCAA Football 14 was found automatically.');
  for (;;) {
    say('A folder picker opens: select your RPCS3 folder (the one with rpcs3.exe).');
    let dir = pickFolder();
    if (!dir) dir = (await question('Or type the RPCS3 folder path (Enter to stop): ')).trim().replace(/^"|"$/g, '');
    if (!dir) throw new Error('no folder chosen');
    const g = isRpcs3Dir(dir) ? describe(path.resolve(dir)) : null;
    if (g) return g;
    say(`  ${dir}: ${isRpcs3Dir(dir) ? 'NCAA Football 14 (BLUS31159) is not installed there' : 'no rpcs3.exe there'}`);
  }
}

// ---- patches ----------------------------------------------------------------------------------------------------
const patchFile = (rpcs3: string) => path.join(rpcs3, 'patches', 'imported_patch.yml');
const patchConfig = (rpcs3: string) => path.join(rpcs3, 'config', 'patch_config.yml');
const readText = (f: string) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null);
const backup = (f: string) => { if (fs.existsSync(f)) fs.copyFileSync(f, `${f}.bak-${stamp()}`); };
function installPatches(rpcs3: string): string[] {
  const entries: PatchEntry[] = P.patches;
  const f = patchFile(rpcs3); fs.mkdirSync(path.dirname(f), { recursive: true });
  const old = readText(f), r = mergePatchEntries(old, P.ppuHash, entries);
  if (r.text !== old) { backup(f); fs.writeFileSync(f, r.text); }
  const cfg = patchConfig(rpcs3); fs.mkdirSync(path.dirname(cfg), { recursive: true });
  const oldCfg = readText(cfg), c = enablePatchEntries(oldCfg, P.ppuHash, entries.map((e) => e.name));
  if (c.text !== oldCfg) { backup(cfg); fs.writeFileSync(cfg, c.text); }
  return [`patches: ${r.changed.length} written, ${r.kept.length} already current; all ${entries.length} enabled`];
}
function disablePatches(rpcs3: string): string[] {
  const cfg = patchConfig(rpcs3); let t = readText(cfg); if (t === null) return ['no patch_config.yml'];
  let n = 0; for (const e of P.patches) { const r = removePatchEntry(t, P.ppuHash, e.name); if (r.removed) { t = r.text; n++; } }
  if (n) { backup(cfg); fs.writeFileSync(cfg, t); }
  return [`patches: ${n} turned off (the entries stay in imported_patch.yml, off)`];
}
const patchStatus = (rpcs3: string) => P.patches.map((p) => { const s = patchEntryState(readText(patchFile(rpcs3)), P.ppuHash, p); return `  ${s === 'current' ? 'installed' : s}${s === 'missing' ? '' : isPatchEnabled(readText(patchConfig(rpcs3)), P.ppuHash, p.name) ? ', on ' : ', OFF'}  ${p.name}`; });

// ---- generic teams' stored rosters (game archives) --------------------------------------------------------------
function rekeyGenerics(rpcs3: string, st: State): string[] {
  const copies = findStdaCopies(gameArchives(rpcs3));
  if (!copies.length) return ['generic rosters: no game archive with the standard-data entry found (nothing to do)'];
  if (copies.every((c) => c.stride === 100)) return ['generic rosters: already at 100-player ids'];
  const dir = newStdaBackupDir(path.join(STATE_DIR, 'backups')); const notes: string[] = []; let wrote = false;
  for (const c of copies) {
    try { const r = rekeyStdaArchive(c.archive, dir, { to: 100, tool: 'PHOENIX26-90.exe' }); wrote ||= r.status === 'rekeyed'; notes.push(`generic rosters in ${path.basename(c.archive)}: ${r.status === 'rekeyed' ? 'updated' : r.status === 'already' ? 'already current' : `skipped (${r.note})`}`); }
    catch (e) { notes.push(`generic rosters in ${path.basename(c.archive)}: NOT changed: ${(e as Error).message}`); }
  }
  if (wrote) { const k = path.resolve(rpcs3).toLowerCase(); const i = st.installs[k] ?? { stdaBackups: [], installedAt: '', version: '' }; i.stdaBackups.push(dir); st.installs[k] = i; notes.push(`  originals backed up in ${dir}`); }
  return notes;
}

// ---- roster save --------------------------------------------------------------------------------------------------
function installRoster(rpcs3: string): string {
  const dir = path.join(rpcs3, 'dev_hdd0', 'home', '00000001', 'savedata', P.roster.dir);
  const same = (n: string, b: string) => { const f = path.join(dir, n); return fs.existsSync(f) && fs.readFileSync(f).equals(Buffer.from(b, 'base64')); };
  if (fs.existsSync(dir) && Object.entries(P.roster.files).every(([n, b]) => same(n, b))) return `roster save ${P.roster.dir}: already installed`;
  let kept = '';
  if (fs.existsSync(dir)) { const to = path.join(STATE_DIR, 'backups', `${P.roster.dir}-${stamp()}`); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.cpSync(dir, to, { recursive: true }); fs.rmSync(dir, { recursive: true }); kept = ` (the old copy is in ${to})`; }
  fs.mkdirSync(dir, { recursive: true });
  for (const [n, b] of Object.entries(P.roster.files)) fs.writeFileSync(path.join(dir, n), Buffer.from(b, 'base64'));
  return `roster save ${P.roster.dir} installed${kept}`;
}

async function waitClosed(rpcs3: string): Promise<boolean> {
  const files = gameArchives(rpcs3).filter((f) => fs.existsSync(f)).concat(path.join(rpcs3, 'rpcs3.exe'));
  while (rpcs3RunningOver(files)) {
    if (YES) { say('RPCS3 is running: close it, then run this again.'); return false; }
    if ((await question('RPCS3 is open. Close it, then press Enter (q to stop): ')).trim().toLowerCase() === 'q') return false;
  }
  return true;
}

async function install(): Promise<void> {
  const g = await chooseGame();
  say(`\nGame: ${label(g)}\n`);
  if (!g.update || g.update < '01.02') { say(`This game has ${g.update ? `update ${g.update}` : 'no update'} installed. The patches only work on the 01.02 update: install it in RPCS3 (File > Install Packages) and run this again.`); return; }
  if (!g.cfbr.length && !(await confirm('College Football Revamped was not found in this install. This roster is built for CFBR (its teams, conferences and logos). Install anyway?', false))) return;
  say('This installs:');
  say(`  - the PHOENIX26 90-man roster save (${P.roster.dir}): 126 FBS teams, 90 players each, current coaches and polls`);
  say(`  - ${P.patches.length} game patches: 90/100-player rosters, jersey #0, any jersey number in Create-a-Player / Edit Player, and two crash fixes`);
  say('  - the generic teams\' stored rosters updated to the 90-man layout');
  say('\nImportant: while the 90-man patches are on, other roster saves and dynasties made without them (CFBR\'s own');
  say('rosters, older dynasties) will not load correctly. Start a new dynasty from this roster. "undo" turns it all off.\n');
  if (!(await confirm('Install now?', true))) return;
  if (!(await waitClosed(g.rpcs3))) return;
  const st = loadState();
  const notes = [...installPatches(g.rpcs3), ...rekeyGenerics(g.rpcs3, st), installRoster(g.rpcs3)];
  const k = path.resolve(g.rpcs3).toLowerCase(); st.installs[k] = { ...(st.installs[k] ?? { stdaBackups: [] }), installedAt: new Date().toISOString(), version: P.version }; saveState(st);
  say(''); for (const n of notes) say(n);
  say(`\nDone. Start NCAA Football 14 in RPCS3, then Rosters > Load Roster > ${P.roster.dir.replace(/^BLUS31159-/, '')}.`);
}

async function undo(): Promise<void> {
  const g = await chooseGame();
  if (!(await confirm(`Turn the patches off and put the game archives back for ${g.rpcs3}? (the roster save stays)`, true))) return;
  if (!(await waitClosed(g.rpcs3))) return;
  const st = loadState(); const k = path.resolve(g.rpcs3).toLowerCase(); const notes = disablePatches(g.rpcs3);
  for (const dir of [...(st.installs[k]?.stdaBackups ?? [])].reverse()) { try { notes.push(...restoreStda(dir)); } catch (e) { notes.push(`NOT restored from ${dir}: ${(e as Error).message}`); } }
  if (st.installs[k]) { st.installs[k]!.stdaBackups = []; saveState(st); }
  for (const n of notes) say(n);
}

async function status(): Promise<void> {
  const g = await chooseGame(); say(label(g)); for (const l of patchStatus(g.rpcs3)) say(l);
  for (const c of findStdaCopies(gameArchives(g.rpcs3))) say(`  generic rosters in ${path.basename(c.archive)}: ${c.error ?? `ids for ${c.stride ?? '?'} players`}`);
  const dir = path.join(g.rpcs3, 'dev_hdd0', 'home', '00000001', 'savedata', P.roster.dir); say(`  roster save: ${fs.existsSync(path.join(dir, 'USR-DATA')) ? 'installed' : 'not installed'}`);
}

async function main(): Promise<void> {
  say(`${TITLE} (built ${P.builtAt})\n`);
  const mode = words[0] ?? 'install';
  if (mode === 'install') await install(); else if (mode === 'undo') await undo(); else if (mode === 'status') await status();
  else say('usage: PHOENIX26-90.exe [install | undo | status] [--rpcs3 DIR] [--yes]');
}
main().catch((e) => { console.error(`\nERROR: ${(e as Error).message}`); process.exitCode = 1; }).finally(async () => {
  if (process.stdin.isTTY && !YES) { try { await question('\nPress Enter to close.'); } catch { /* closed */ } }
  rl.close();
});
