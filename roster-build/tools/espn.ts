// ESPN team ids for the PHOENIX26 teams and each team's ESPN roster (name, number, position, size, class, headshot)
// plus its head coach. Cached in fbs2026/scrape/espn/. Used as the roster source where the school's own page cannot
// be read (Arkansas, Utah State), as the photo source where the page has none, and for head coach names.
// Usage: npx tsx espn.ts [--refresh]
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const FBS = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(FBS, 'scrape', 'espn');
mkdirSync(DIR, { recursive: true });
const refresh = process.argv.includes('--refresh');
const teams = JSON.parse(readFileSync(join(FBS, 'config', 'phx_teams.json'), 'utf8')) as { tgid: number; tdna: string; tmna: string }[];

async function getJson(url: string, cache: string): Promise<any> {
  if (!refresh && existsSync(cache)) return JSON.parse(readFileSync(cache, 'utf8'));
  for (let a = 1; a <= 3; a++) {
    try { const r = await fetch(url, { signal: AbortSignal.timeout(30_000) }); if (r.ok) { const j = await r.json(); writeFileSync(cache, JSON.stringify(j)); return j; } }
    catch { /* retry */ }
    await new Promise((res) => setTimeout(res, 1500 * a));
  }
  throw new Error(`fetch failed: ${url}`);
}

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
const all = await getJson('https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams?limit=1000', join(DIR, 'teams.json'));
const espnTeams = (all.sports[0].leagues[0].teams as { team: any }[]).map((x) => x.team);
const byDisplay = new Map(espnTeams.map((t) => [norm(t.displayName), t]));
// PHOENIX26 short names that differ from ESPN's location
const ALIAS: Record<number, string> = { 18: 'UCF Knights', 32: "Hawai'i Rainbow Warriors", 45: 'LSU Tigers', 53: 'Middle Tennessee Blue Raiders', 65: 'UL Monroe Warhawks', 83: 'SMU Mustangs', 86: "Louisiana Ragin' Cajuns", 89: 'TCU Horned Frogs', 98: 'UAB Blazers', 100: 'Charlotte 49ers', 101: 'UNLV Rebels', 102: 'USC Trojans', 105: 'UTEP Miners', 144: 'South Florida Bulls', 211: 'Western Kentucky Hilltoppers', 229: 'Florida Atlantic Owls', 232: 'UTSA Roadrunners', 234: 'Old Dominion Monarchs', 16: 'BYU Cougars', 49: 'Miami Hurricanes', 50: 'Miami (OH) RedHawks', 63: 'NC State Wolfpack', 73: 'Ole Miss Rebels', 34: 'App State Mountaineers' };
const map: { tgid: number; tdna: string; espn_id: string; espn_name: string }[] = [];
const missing: string[] = [];
for (const t of teams) {
  const want = ALIAS[t.tgid] ?? `${t.tdna} ${t.tmna}`;
  const e = byDisplay.get(norm(want));
  if (!e) { missing.push(`${t.tgid} ${want}`); continue; }
  map.push({ tgid: t.tgid, tdna: t.tdna, espn_id: String(e.id), espn_name: e.displayName });
}
if (missing.length) { console.log(`no ESPN team for: ${missing.join(' | ')}`); process.exitCode = 1; }
writeFileSync(join(FBS, 'config', 'espn_teams.json'), JSON.stringify(map, null, 1));

const coaches: { tgid: number; tdna: string; first: string; last: string; experience: number | string }[] = [];
let players = 0;
const queue = [...map];
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let m = queue.shift(); m; m = queue.shift()) {
    const j = await getJson(`https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams/${m.espn_id}/roster`, join(DIR, `roster_${m.tgid}.json`));
    for (const g of j.athletes ?? []) players += g.items.length;
    const c = (j.coach ?? [])[0];
    coaches.push({ tgid: m.tgid, tdna: m.tdna, first: c?.firstName ?? '', last: c?.lastName ?? '', experience: c?.experience ?? '' });
  }
}));
coaches.sort((a, b) => a.tgid - b.tgid);
writeFileSync(join(FBS, 'coaches', 'espn_head_coaches.json'), JSON.stringify(coaches, null, 1));
console.log(`${map.length} teams mapped; ${players} ESPN roster entries; head coaches -> coaches/espn_head_coaches.json`);
