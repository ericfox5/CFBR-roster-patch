// export.mts <USR-DATA> <out dir>: read only. Writes play.tsv (every PLAY cell, with the team name) and team.tsv (TGID, name,
// CGID) for gen_plan.py.   npx tsx roster-build/dedup/export.mts <save>/USR-DATA <dir>
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseTdb } from '../../src/lib/tdb/index.ts';
const [f, out] = process.argv.slice(2) as [string, string]; mkdirSync(out, { recursive: true });
const d: any = parseTdb(new Uint8Array(readFileSync(f)));
const T = d.table('TEAM'); const tn = new Map<number, [string, number]>(); const TL = ['TGID\tteam\tCGID\tLGID'];
for (let i = 0; i < T.recordCount; i++) { tn.set(+T.get(i, 'TGID'), [String(T.get(i, 'TDNA')), +T.get(i, 'LGID')]); TL.push([T.get(i, 'TGID'), T.get(i, 'TDNA'), T.get(i, 'CGID'), T.get(i, 'LGID')].join('\t')); }
const P = d.table('PLAY'); const F = P.fields.map((x: any) => x.name); const L = [['idx', 'team', 'LGID', ...F].join('\t')];
for (let i = 0; i < P.recordCount; i++) { const r = P.row(i); const t = tn.get(+r.TGID) ?? ['?', -1]; L.push([i, t[0], t[1], ...F.map((k: string) => r[k])].join('\t')); }
writeFileSync(join(out, 'play.tsv'), L.join('\n') + '\n'); writeFileSync(join(out, 'team.tsv'), TL.join('\n') + '\n');
console.log(`${P.recordCount} players, ${T.recordCount} teams -> ${out}`);
