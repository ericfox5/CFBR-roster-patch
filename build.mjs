// Builds dist/PHOENIX26-90.exe (Node SEA): the PHOENIX26 90-man roster save plus the game patches it needs, for an
// RPCS3 install of NCAA Football 14 with College Football Revamped.
//   npm run build -- [--roster <save folder>] [--patches <rpcs3-patches.yml>] [--version 1.0.1] [--no-exe]
// Inputs, not in git (see README): private/roster/BLUS31159-ROSTER-PHX26-90 (made by roster-build/) and
// private/rpcs3-patches.yml (the FCS mod companion's RPCS3 patch file). Patch names are kept as they are there, so an
// install that also has the FCS mod companion's patches gets no second copy of any entry.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import { writeChecksum } from './checksum.mjs';
import { assertNoLocalPaths } from './no-local-paths.mjs';

export const PHOENIX_PATCHES = [
  'FCS mod: preseason All-Conference crash fix',
  'FCS mod: jersey #0',
  'FCS mod: 100-player rosters',
  'FCS mod: 100-player rosters (capacity)',
  'FCS mod: 100-player rosters (player table)',
  'FCS mod: 100-player rosters (offseason)',
  'FCS mod: long snapper recruiting fix',
  'FCS mod: Create-a-Player and Edit Player any jersey number',
];

const here = path.dirname(fileURLToPath(import.meta.url));
const root = here;
const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
const run = (cmd, a) => { const r = spawnSync(cmd, a, { cwd: root, stdio: 'inherit', shell: false }); if (r.status !== 0) throw new Error(`${cmd} ${a.join(' ')} failed (exit ${r.status})`); };

// ---- patches
const yml = fs.readFileSync(opt('patches') ?? path.join(root, 'private', 'rpcs3-patches.yml'), 'utf8');
const ppuHash = /^(PPU-[0-9a-f]{40}):/m.exec(yml)?.[1]; if (!ppuHash) throw new Error('no PPU hash in rpcs3-patches.yml');
const all = []; let cur = null;
for (const line of yml.split(/\r?\n/)) {
  const h = /^  "(.+)":\s*$/.exec(line);
  if (h) { cur = { name: h[1], lines: [line] }; all.push(cur); } else if (cur && (line.startsWith('    ') || line.trim() === '')) { if (line.trim()) cur.lines.push(line); }
}
const patches = PHOENIX_PATCHES.map((name) => {
  const p = all.find((x) => x.name === name); if (!p) throw new Error(`patch "${name}" is not in rpcs3-patches.yml`);
  return { name, block: p.lines.join('\n') + '\n', words: p.lines.filter((l) => l.includes('be32')).length };
});
// no two shipped entries may write the same address (the any-number and jersey #0 entries are designed apart), except
// 0x453968: the 100-player entry re-emits a word inside the All-Conference fix's moved block and must come after it
// (spike/blaze/NOTES.md "All-Conference then stride"), which PHOENIX_PATCHES' order keeps
const KNOWN_OVERLAP = new Set([0x453968]);
const seen = new Map();
for (const p of patches) for (const m of p.block.matchAll(/^\s*- \[ *be32, *(0x[0-9a-fA-F]+),/gm)) { const va = Number(m[1]); if (seen.has(va) && seen.get(va) !== p.name && !KNOWN_OVERLAP.has(va)) throw new Error(`0x${va.toString(16)} written by "${seen.get(va)}" and "${p.name}"`); seen.set(va, p.name); }

// ---- roster
const rosterDir = opt('roster') ?? path.join(root, 'private', 'roster', 'BLUS31159-ROSTER-PHX26-90');
const files = {};
for (const f of ['USR-DATA', 'PARAM.SFO', 'ICON0.PNG', 'HED-DATA']) { const p = path.join(rosterDir, f); if (!fs.existsSync(p)) throw new Error(`${p} missing`); files[f] = fs.readFileSync(p).toString('base64'); }
if (Buffer.from(files['USR-DATA'], 'base64').length !== 0x1c0000) throw new Error('USR-DATA is not a 90-man save (0x1c0000 bytes)');
const version = opt('version') ?? '1.0.1';
const payload = { version, builtAt: new Date().toISOString().slice(0, 16).replace('T', ' '), ppuHash, patches, roster: { dir: path.basename(rosterDir), files, note: '' } };
fs.mkdirSync(path.join(here, 'generated'), { recursive: true });
fs.writeFileSync(path.join(here, 'generated', 'payload.json'), JSON.stringify(payload));
console.log(`payload: ${patches.length} patch entries (${patches.reduce((a, p) => a + p.words, 0)} words), roster ${payload.roster.dir}`);

// ---- bundle (programs are started only through src/lib/system.ts: Windows tools by full path, never a shell)
const dist = path.join(here, 'dist'); fs.mkdirSync(dist, { recursive: true });
const bundle = path.join(dist, 'phoenix26-90.cjs');
const guardFile = path.join(here, 'src', 'lib', 'system.ts');
const guard = { name: 'guard-child-process', setup(b) { b.onResolve({ filter: /^(node:)?child_process$/ }, (a) => (path.resolve(a.importer) === guardFile ? null : { path: guardFile })); } };
const built = await build({ entryPoints: [path.join(here, 'src', 'main.ts')], bundle: true, platform: 'node', format: 'cjs', target: 'node20', outfile: bundle, logLevel: 'warning', legalComments: 'none', plugins: [guard], metafile: true });
const direct = Object.entries(built.metafile.inputs).filter(([f, i]) => path.resolve(f) !== guardFile && i.imports.some((m) => /^(node:)?child_process$/.test(m.path))).map(([f]) => f);
if (direct.length) throw new Error(`these files start programs without src/lib/system.ts: ${direct.join(', ')}`);
console.log(`bundle: ${bundle} (${(fs.statSync(bundle).size / 1024).toFixed(0)} KB)`);
if (args.includes('--no-exe')) process.exit(0);

// ---- single executable
const seaCfg = path.join(dist, 'phoenix-sea-config.json'), blob = path.join(dist, 'phoenix-sea-prep.blob');
// paths relative to the repo (run() starts node there): the blob records the main script's folder, and an absolute one
// would put the builder's own folder names into the published exe
const rel = (p) => path.relative(root, p).split(path.sep).join('/');
fs.writeFileSync(seaCfg, JSON.stringify({ main: rel(bundle), output: rel(blob), disableExperimentalSEAWarning: true }));
run(process.execPath, ['--experimental-sea-config', seaCfg]);
const exe = path.join(dist, 'PHOENIX26-90.exe');
fs.copyFileSync(process.execPath, exe);
run(process.execPath, [path.join(root, 'node_modules', 'postject', 'dist', 'cli.js'), exe, 'NODE_SEA_BLOB', blob, '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2']);
assertNoLocalPaths([exe]); // no folder or user names of this PC in the exe (no-local-paths.mjs)
const sum = writeChecksum(exe);
console.log(`exe: ${exe} (${(fs.statSync(exe).size / 1048576).toFixed(0)} MB); sha256 ${sum.sha256}`);
