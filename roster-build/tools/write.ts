// write: PHOENIX26 + plan.json + faces/face_pick.csv + coaches + polls -> fbs2026/out/BLUS31159-ROSTER-PHX26-90/
//  1. re-key PHOENIX26 to PGID = TGID * 100 + slot (the "100-player rosters" game patches) and grow PLAY
//  2. matched rows: PJEN, PYEA, PRSD from the 2026 roster (nothing else)
//  3. new rows: addPlayer from the team-mate template, then name / number / class / size / position and the donor's
//     ratings, POVR, PIMP, PTEN and body shape; face (PGHE) and hair colour (PHCL) from face_pick.csv
//  4. COCH head-coach names (ESPN, see coaches.ts notes), TEAM.TCRK / TMRK from polls/team_ranks.csv
//  5. rows sorted contiguous per team, serialized, padded to the patched game's roster buffer (0x1c0000), verified
//     against PHOENIX26 field by field (only the fields above may differ on existing rows), PARAM.SFO renamed.
// Usage (from football-sim-project): npx tsx <Rosters>/fbs2026/tools/write.ts
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { parseTdb, serializeTdb, verifyTdb } from '../../tools/src/lib/tdb.ts';
import { rekeyStride, addPlayer } from '../../tools/src/lib/ncaa14.ts';
import { patchSfoStrings, getSfoString } from '../../tools/src/sfo.ts';
import { readCsvObjects, writeCsvObjects } from '../../tools/src/report.ts';
import { DONOR_FIELDS, PHOENIX_USR } from './common.ts';

const FBS = join(dirname(fileURLToPath(import.meta.url)), '..');
export const SAVE_NAME = 'BLUS31159-ROSTER-PHX26-90', SUB_TITLE = 'ROSTER-PHX26-90', LIST_PARAM = 'PHX2690';
const OUT = join(FBS, 'out', SAVE_NAME);
const STRIDE = 100, PAD = 0x1c0000;

interface Match { tgid: number; pgid: number; pjenOld: number; pjenNew: number | null; pyeaOld: number; pyeaNew: number | null; prsdOld: number; prsdNew: number | null }
interface Add { tgid: number; ppos: number; player: string; first: string; last: string; pjen: number; pyea: number; prsd: number; phgt: number; pwgt: number; donor: number; template: number }
const plan = JSON.parse(readFileSync(join(FBS, 'plan', 'plan.json'), 'utf8')) as { phoenixSha256: string; matches: Match[]; adds: Add[] };
const srcBytes = readFileSync(PHOENIX_USR);
if (createHash('sha256').update(srcBytes).digest('hex') !== plan.phoenixSha256) throw new Error('PHOENIX26 changed since plan.ts ran');
const orig = parseTdb(new Uint8Array(srcBytes));
const file = parseTdb(new Uint8Array(srcBytes));
const play = file.table('PLAY');
const rk = rekeyStride(file, { from: 70, to: STRIDE });
console.log(`re-keyed ${rk.rekeyed} PGID cells (${rk.perTable.join(', ')}); PLAY max ${rk.playMax.join(' -> ')}`);
const newPgid = (old: number) => Math.floor(old / 70) * STRIDE + (old % 70);
const idxOf = new Map<number, number>(); for (let i = 0; i < play.recordCount; i++) idxOf.set(Number(play.get(i, 'PGID')), i);

// 2. matched rows
let numCells = 0, yearCells = 0;
for (const m of plan.matches) {
  const i = idxOf.get(newPgid(m.pgid)); if (i === undefined) throw new Error(`no row for PGID ${m.pgid}`);
  if (m.pjenNew !== null && Number(play.get(i, 'PJEN')) !== m.pjenNew) { play.set(i, 'PJEN', m.pjenNew); numCells++; }
  if (m.pyeaNew !== null) {
    if (Number(play.get(i, 'PYEA')) !== m.pyeaNew) { play.set(i, 'PYEA', m.pyeaNew); yearCells++; }
    // a redshirt the site shows is added; one it does not show is kept (most sites only list the academic year)
    if (m.prsdNew !== null && m.prsdNew > Number(play.get(i, 'PRSD'))) { play.set(i, 'PRSD', m.prsdNew); yearCells++; }
  }
}

// 3. new rows
const facePath = join(FBS, 'faces', 'face_pick.csv');
const faces = new Map<string, { pghe: number; phcl: number }>();
if (existsSync(facePath)) for (const r of readCsvObjects(facePath)) faces.set(r['player']!, { pghe: Number(r['pghe']), phcl: Number(r['phcl']) });
else console.log('WARNING: no faces/face_pick.csv: new players keep their template face');
const donorVals = new Map<number, Record<string, number>>();
for (let i = 0; i < orig.table('PLAY').recordCount; i++) {
  const t = orig.table('PLAY'); const v: Record<string, number> = {}; for (const f of DONOR_FIELDS) v[f] = Number(t.get(i, f)); donorVals.set(Number(t.get(i, 'PGID')), v);
}
let added = 0, faced = 0;
const addedPgids: { player: string; pgid: number; tgid: number }[] = [];
for (const a of plan.adds) {
  const d = donorVals.get(a.donor); if (!d) throw new Error(`donor ${a.donor} missing`);
  const f = faces.get(a.player);
  const fields: Record<string, number | string> = { ...d, PFNA: a.first, PLNA: a.last, PJEN: a.pjen, PYEA: a.pyea, PRSD: a.prsd, PHGT: a.phgt, PWGT: a.pwgt, PPOS: a.ppos, PINJ: d['PINJ']! };
  if (f) { fields['PGHE'] = f.pghe; fields['PHCL'] = f.phcl; faced++; }
  const { pgid } = addPlayer(file, { tgid: a.tgid, template: newPgid(a.template), stride: STRIDE, slots: 99, fields });
  addedPgids.push({ player: a.player, pgid, tgid: a.tgid }); added++;
}

// 4. coaches + polls
let coachCells = 0, pollCells = 0;
const coachChanges: Record<string, string | number>[] = [];
const espnCoaches = JSON.parse(readFileSync(join(FBS, 'coaches', 'espn_head_coaches.json'), 'utf8')) as { tgid: number; tdna: string; first: string; last: string }[];
const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');
const coch = file.table('COCH');
for (const c of espnCoaches) {
  if (!c.first || !c.last) continue; // ESPN lists nobody (Akron, Eastern Michigan): PHOENIX26's name stays
  for (let i = 0; i < coch.recordCount; i++) {
    if (Number(coch.get(i, 'TGID')) !== c.tgid || Number(coch.get(i, 'COPS')) !== 0) continue;
    const cf = String(coch.get(i, 'CFNM')), cl = String(coch.get(i, 'CLNM'));
    if (norm(cf + cl) === norm(c.first + c.last)) continue; // formatting only (G.J. / GJ, double spaces)
    coch.set(i, 'CFNM', c.first.slice(0, 15)); coch.set(i, 'CLNM', c.last.slice(0, 15)); coachCells += 2;
    coachChanges.push({ tgid: c.tgid, team: c.tdna, before: `${cf} ${cl}`, after: `${c.first} ${c.last}` });
  }
}
const team = file.table('TEAM');
const tIdx = new Map<number, number>(); for (let i = 0; i < team.recordCount; i++) tIdx.set(Number(team.get(i, 'TGID')), i);
const ranks = readCsvObjects(join(FBS, 'polls', 'team_ranks.csv'));
if (ranks.length !== 126) throw new Error(`team_ranks.csv has ${ranks.length} rows`);
for (const col of ['coaches_rank', 'ap_rank']) { const s = new Set(ranks.map((r) => Number(r[col]))); if (s.size !== 126 || Math.min(...s) !== 1 || Math.max(...s) !== 126) throw new Error(`${col} is not 1..126`); }
for (const r of ranks) {
  const i = tIdx.get(Number(r['tgid'])); if (i === undefined) throw new Error(`TEAM ${r['tgid']} missing`);
  for (const [f, v] of [['TCRK', Number(r['coaches_rank'])], ['TMRK', Number(r['ap_rank'])]] as const) if (Number(team.get(i, f)) !== v) { team.set(i, f, v); pollCells++; }
}

// 5. contiguous rows, serialize, verify
const L = play.header.lengthBytes, order: { pgid: number; i: number }[] = [];
for (let i = 0; i < play.recordCount; i++) order.push({ pgid: Number(play.get(i, 'PGID')), i });
order.sort((a, b) => a.pgid - b.pgid);
const sorted = new Uint8Array(play.data.length); sorted.set(play.data.subarray(play.recordCount * L), play.recordCount * L);
order.forEach((o, k) => sorted.set(play.data.subarray(o.i * L, (o.i + 1) * L), k * L));
play.data.set(sorted);
const bytes = serializeTdb(file, { padTo: PAD });
const vp = verifyTdb(bytes, file); if (vp.length) throw new Error(`does not verify: ${JSON.stringify(vp.slice(0, 3))}`);

// field-level check against PHOENIX26: re-read and compare every existing row
const back = parseTdb(bytes), bp = back.table('PLAY'), op = orig.table('PLAY');
const bIdx = new Map<number, number>(); for (let i = 0; i < bp.recordCount; i++) bIdx.set(Number(bp.get(i, 'PGID')), i);
const ALLOWED = new Set(['PGID', 'POID', 'PJEN', 'PYEA', 'PRSD']);
const fieldDiff: Record<string, number> = {}; const problems: string[] = [];
for (let i = 0; i < op.recordCount; i++) {
  const j = bIdx.get(newPgid(Number(op.get(i, 'PGID')))); if (j === undefined) { problems.push(`row ${op.get(i, 'PGID')} lost`); continue; }
  for (const f of op.fields) { if (String(op.get(i, f.name)) !== String(bp.get(j, f.name))) { fieldDiff[f.name] = (fieldDiff[f.name] ?? 0) + 1; if (!ALLOWED.has(f.name)) problems.push(`PGID ${op.get(i, 'PGID')} ${f.name}`); } }
}
const perTeam = new Map<number, number>(); for (let i = 0; i < bp.recordCount; i++) { const t = Number(bp.get(i, 'TGID')); perTeam.set(t, (perTeam.get(t) ?? 0) + 1); if (Math.floor(Number(bp.get(i, 'PGID')) / STRIDE) !== t) problems.push(`PGID ${bp.get(i, 'PGID')} outside team ${t}`); }
for (const [t, n] of perTeam) if (n > 90) problems.push(`team ${t} has ${n} rows`);
if (problems.length) throw new Error(`verification failed (${problems.length}): ${problems.slice(0, 8).join('; ')}`);

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'USR-DATA'), bytes);
const srcDir = dirname(PHOENIX_USR);
for (const f of ['ICON0.PNG', 'HED-DATA']) copyFileSync(join(srcDir, f), join(OUT, f));
const sfo = patchSfoStrings(new Uint8Array(readFileSync(join(srcDir, 'PARAM.SFO'))), { SAVEDATA_DIRECTORY: SAVE_NAME, SUB_TITLE, SAVEDATA_LIST_PARAM: LIST_PARAM });
writeFileSync(join(OUT, 'PARAM.SFO'), sfo);
writeCsvObjects(join(FBS, 'out', 'added_pgids.csv'), addedPgids);
writeCsvObjects(join(FBS, 'out', 'coach_changes.csv'), coachChanges);
const sha = createHash('sha256').update(bytes).digest('hex');
console.log(`matched rows: ${numCells} numbers, ${yearCells} class/redshirt cells; added ${added} players (${faced} with a picked face); COCH ${coachCells} cells (${coachChanges.length} head coaches); TEAM poll cells ${pollCells}`);
console.log(`existing-row field changes: ${JSON.stringify(fieldDiff)}`);
console.log(`teams: ${perTeam.size}, rows ${bp.recordCount}, min ${Math.min(...perTeam.values())} max ${Math.max(...perTeam.values())}; dbSize ${file.header.dbSize}; ${bytes.length} bytes; sha256 ${sha}`);
console.log(`PARAM.SFO: ${getSfoString(sfo, 'SAVEDATA_DIRECTORY')} / ${getSfoString(sfo, 'SUB_TITLE')} / ${getSfoString(sfo, 'SAVEDATA_LIST_PARAM')} -> ${OUT}`);
