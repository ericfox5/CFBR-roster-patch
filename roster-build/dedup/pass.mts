// pass.mts <in save dir> <out save dir> <plan.json>  (1.0.1): applies the duplicate-player plan (gen_plan.py) to PLAY of
// the CFBR roster save USR-DATA. Content-checked: each plan row is found by PGID + TGID + team name and its "expect" cells must hold
// the 1.0.0 values. Every other cell of every table must stay as it is (cell read-back); changed bytes only inside the touched PLAY
// rows + the CRC word after PLAY; verifyTdb; length kept; round trip of the input byte-identical. PARAM.SFO, ICON0.PNG, HED-DATA:
// byte copies. Deterministic.
import fs from 'node:fs'; import { createHash } from 'node:crypto';
import { parseTdb, serializeTdb, verifyTdb } from '../../src/lib/tdb/index.ts';
const [IN, OUT, PLAN_F] = process.argv.slice(2) as [string, string, string];
if (!IN || !OUT || !PLAN_F) throw new Error('usage: pass.mts <in save dir> <out save dir> <plan.json>');
if (OUT.replace(/\\/g, '/').replace(/\/$/, '').toLowerCase() === IN.replace(/\\/g, '/').replace(/\/$/, '').toLowerCase()) throw new Error('out = in');
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
type PR = { case: string; pgid: number; tgid: number; team: string; expect: Record<string, number | string>; set: Record<string, number | string> };
const planBytes = new Uint8Array(fs.readFileSync(PLAN_F)); const PLAN: PR[] = JSON.parse(new TextDecoder().decode(planBytes)).rows;
if (new Set(PLAN.map((r) => r.pgid)).size !== PLAN.length) throw new Error('plan: a PGID twice');
for (const r of PLAN) if (Math.floor(r.pgid / 100) !== r.tgid) throw new Error(`plan: PGID ${r.pgid} not of TGID ${r.tgid}`);
const byPg = new Map(PLAN.map((r) => [r.pgid, r]));
const b = new Uint8Array(fs.readFileSync(`${IN}/USR-DATA`));
const d: any = parseTdb(b); if (sha(serializeTdb(parseTdb(b) as any)) !== sha(b)) throw new Error('parse/serialize round trip not byte-identical');
const P = d.table('PLAY'), T = d.table('TEAM');
const tname = new Map<number, string>(); for (let i = 0; i < T.recordCount; i++) tname.set(+T.get(i, 'TGID'), String(T.get(i, 'TDNA')));
const ix = new Map<number, number>(); for (let i = 0; i < P.recordCount; i++) { const g = +P.get(i, 'PGID'); if (ix.has(g)) throw new Error(`PGID ${g} twice`); ix.set(g, i); }
let cells = 0; const log: string[] = [];
for (const r of PLAN) {
  const i = ix.get(r.pgid); if (i === undefined) throw new Error(`${r.case} PGID ${r.pgid} not in PLAY`);
  if (+P.get(i, 'TGID') !== r.tgid || tname.get(r.tgid) !== r.team) throw new Error(`${r.case} PGID ${r.pgid}: TGID ${P.get(i, 'TGID')} ${tname.get(r.tgid)} (want ${r.tgid} ${r.team})`);
  for (const [k, v] of Object.entries(r.expect)) if (P.get(i, k) !== v) throw new Error(`${r.case} PGID ${r.pgid}: ${k} = ${P.get(i, k)}, plan expects ${v} (input is not the 1.0.0 roster)`);
  for (const [k, v] of Object.entries(r.set)) { const f = P.field(k);
    if (typeof v === 'number' && (v < 0 || v >= 2 ** f.bits)) throw new Error(`${r.case} ${k}=${v} does not fit ${f.bits} bits`);
    if (typeof v === 'string' && v.length * 8 > f.bits) throw new Error(`${r.case} ${k}="${v}" does not fit ${f.bits} bits`);
    if (P.get(i, k) !== v) { P.set(i, k, v); cells++; } }
  log.push(`  ${r.case} PGID ${r.pgid} ${r.team.padEnd(18)} ${r.expect.PFNA} ${r.expect.PLNA} #${r.expect.PJEN} -> ${P.get(i, 'PFNA')} ${P.get(i, 'PLNA')} #${P.get(i, 'PJEN')} (${Object.keys(r.set).length} cells)`);
}
const out = serializeTdb(d); const vp = verifyTdb(out, parseTdb(out)); if (vp.length) throw new Error(`verifyTdb ${JSON.stringify(vp).slice(0, 300)}`);
if (out.length !== b.length) throw new Error(`length ${b.length} -> ${out.length}`);
// cell read-back over every table
const A: any = parseTdb(b), B: any = parseTdb(out); let seen = 0;
for (const ta of A.tables) { const tb = B.table(ta.name);
  if (ta.recordCount !== tb.recordCount || JSON.stringify(ta.fields.map((f: any) => [f.name, f.bits])) !== JSON.stringify(tb.fields.map((f: any) => [f.name, f.bits]))) throw new Error(`${ta.name} shape changed`);
  for (let i = 0; i < ta.recordCount; i++) for (const f of ta.fields) { const x = ta.get(i, f.name), y = tb.get(i, f.name); if (x === y) continue;
    const r = ta.name === 'PLAY' ? byPg.get(+ta.get(i, 'PGID')) : undefined;
    if (!r || !(f.name in r.set) || r.set[f.name] !== y) throw new Error(`unintended change ${ta.name}[${i}].${f.name} ${x} -> ${y}`); seen++; } }
if (seen !== cells) throw new Error(`read-back ${seen} cells != ${cells} set`);
// byte read-back: only inside touched PLAY rows or the CRC word right after PLAY's data
const dataStart = 0x18 + A.directory.length * 8; const ti = A.tables.findIndex((t: any) => t.name === 'PLAY'); const tP = A.tables[ti];
const pos = dataStart + A.directory[A.directory.findIndex((x: any) => x.name === 'PLAY')].offset + 40 + tP.fieldDefsRaw.length;
const nt = A.tables[ti + 1]; const cw = nt ? dataStart + A.directory[A.directory.findIndex((x: any) => x.name === nt.name)].offset : A.header.dbSize - 4;
const lb = tP.header.lengthBytes; const okB = new Set<number>();
for (let i = 0; i < tP.recordCount; i++) if (byPg.has(+tP.get(i, 'PGID'))) for (let k = 0; k < lb; k++) okB.add(pos + i * lb + k);
let nb = 0; for (let k = 0; k < b.length; k++) if (b[k] !== out[k]) { nb++; if (!okB.has(k) && !(k >= cw && k < cw + 4)) throw new Error(`byte 0x${k.toString(16)} changed outside the touched PLAY rows and the CRC word`); }
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(`${OUT}/USR-DATA`, out);
for (const f of ['PARAM.SFO', 'ICON0.PNG', 'HED-DATA']) fs.copyFileSync(`${IN}/${f}`, `${OUT}/${f}`);
if (sha(new Uint8Array(fs.readFileSync(`${OUT}/USR-DATA`))) !== sha(out)) throw new Error('write');
const L = [`pass.mts: ${PLAN.length} plan rows (${new Set(PLAN.map((r) => r.tgid)).size} teams), plan sha256 ${sha(planBytes)}`,
  `in  USR-DATA ${sha(b)} ${b.length} B`, `out USR-DATA ${sha(out)} ${out.length} B`,
  `PASS: ${cells} cells set in ${PLAN.length} PLAY rows; ${nb} bytes differ (inside those rows + the CRC word after PLAY); verifyTdb OK; round trip OK; length kept; every other cell of every table unchanged`,
  'ROWS:', ...log, ''];
fs.writeFileSync(`${OUT}/../pass-report.txt`, L.join('\n')); console.log(L.slice(0, 4).join('\n'));
