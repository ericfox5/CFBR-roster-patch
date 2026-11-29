// Headshots for the face step: every added player (school photo, else ESPN) and a calibration sample of matched
// players (up to 30 per team, whose PHOENIX26 face is the reference). -> fbs2026/photos/<file>, photos/manifest.csv
// Usage (from football-sim-project): npx tsx <Rosters>/fbs2026/tools/photos.ts
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeCsvObjects } from '../../tools/src/report.ts';
import type { Player } from '../../tools/src/normalize.ts';

const FBS = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(FBS, 'photos', 'img');
mkdirSync(DIR, { recursive: true });
const plan = JSON.parse(readFileSync(join(FBS, 'plan', 'plan.json'), 'utf8')) as { matches: { tgid: number; team: string; pgid: number; player: string; fullName: string }[]; adds: { tgid: number; team: string; player: string; fullName: string; headshot: string; espnHeadshot: string }[] };
const players = new Map((JSON.parse(readFileSync(join(FBS, 'normalized', 'players.json'), 'utf8')) as Player[]).map((p) => [p.id, p]));
const raw = JSON.parse(readFileSync(join(FBS, 'scrape', 'raw-dataset.json'), 'utf8')) as Record<string, unknown>[];

interface Job { role: 'add' | 'calib'; tgid: number; team: string; player: string; full_name: string; pgid: number | ''; source: 'school' | 'espn'; url: string; file: string }
const jobs: Job[] = [];
const safe = (s: string) => s.replace(/[^a-z0-9]+/gi, '_');
for (const a of plan.adds) {
  if (a.headshot) jobs.push({ role: 'add', tgid: a.tgid, team: a.team, player: a.player, full_name: a.fullName, pgid: '', source: 'school', url: a.headshot, file: `${safe(a.player)}_s.img` });
  if (a.espnHeadshot && a.espnHeadshot !== a.headshot) jobs.push({ role: 'add', tgid: a.tgid, team: a.team, player: a.player, full_name: a.fullName, pgid: '', source: 'espn', url: a.espnHeadshot, file: `${safe(a.player)}_e.img` });
}
const perTeam = new Map<number, number>();
for (const m of plan.matches) {
  const p = players.get(m.player); if (!p?.headshotUrl) continue;
  const n = perTeam.get(m.tgid) ?? 0; if (n >= 30) continue; perTeam.set(m.tgid, n + 1);
  jobs.push({ role: 'calib', tgid: m.tgid, team: m.team, player: m.player, full_name: m.fullName, pgid: m.pgid, source: 'school', url: p.headshotUrl, file: `${safe(m.player)}_s.img` });
  const e = String(raw[p.src]?.['espn_headshot_url'] ?? '');
  if (e && e !== p.headshotUrl) jobs.push({ role: 'calib', tgid: m.tgid, team: m.team, player: m.player, full_name: m.fullName, pgid: m.pgid, source: 'espn', url: e, file: `${safe(m.player)}_e.img` });
}
const headers = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36', accept: 'image/avif,image/webp,image/png,image/jpeg,*/*' };
const status = new Map<string, string>();
const queue = [...jobs];
let done = 0;
await Promise.all(Array.from({ length: 10 }, async () => {
  for (let j = queue.shift(); j; j = queue.shift()) {
    const path = join(DIR, j.file);
    if (existsSync(path) && statSync(path).size > 1500) { status.set(j.file, 'downloaded'); continue; }
    let st = 'failed';
    for (let a = 1; a <= 3 && st !== 'downloaded'; a++) {
      try {
        const r = await fetch(j.url, { headers, signal: AbortSignal.timeout(30_000) });
        const buf = new Uint8Array(await r.arrayBuffer());
        if (r.ok && buf.length > 1500) { writeFileSync(path, buf); st = 'downloaded'; } else st = `http_${r.status}_${buf.length}`;
      } catch (e) { st = `error ${(e as Error).message.slice(0, 40)}`; }
    }
    status.set(j.file, st);
    if (++done % 500 === 0) console.log(`  ${done}/${jobs.length}`);
  }
}));
writeCsvObjects(join(FBS, 'photos', 'manifest.csv'), jobs.map((j) => ({ ...j, status: status.get(j.file) ?? '' })));
const ok = jobs.filter((j) => status.get(j.file) === 'downloaded');
console.log(`${ok.length}/${jobs.length} photos (adds ${ok.filter((j) => j.role === 'add').length}, calibration ${ok.filter((j) => j.role === 'calib').length}) -> ${DIR}`);
