// FBS preflight: for every PHOENIX26 team, fetch https://<host>/sports/football/roster/2026 (then /roster), keep the html,
// and run the actor's own extractor on it, so we know which sites the scraper can read before any Apify run.
// Usage (from football-sim-project): npx tsx <Rosters>/fbs2026/tools/preflight.ts [--only 3,70]
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const HERE = dirname(fileURLToPath(import.meta.url));
const FBS = join(HERE, '..');
const ACTOR = join(FBS, '..', 'actor');
const PAGES = join(FBS, 'scrape', 'pages');
mkdirSync(PAGES, { recursive: true });

const only = process.argv.includes('--only') ? new Set(process.argv[process.argv.indexOf('--only') + 1]!.split(',').map(Number)) : null;
const teams = JSON.parse(readFileSync(join(FBS, 'config', 'phx_teams.json'), 'utf8')) as { tgid: number; tdna: string }[];
const hosts = new Map(readFileSync(join(FBS, 'config', 'fbs_hosts.csv'), 'utf8').trim().split(/\r?\n/).slice(1).map((l) => { const [t, h] = l.split(','); return [Number(t), h!.trim()]; }));

const require = createRequire(join(ACTOR, 'package.json'));
const cheerio = require('cheerio') as { load: (html: string) => unknown };
const mod = (await import(pathToFileURL(join(ACTOR, 'src', 'extractors.js')).href)) as { extractRosterPage: (a: unknown) => { players: Record<string, unknown>[]; platform: string } };
const headers = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'accept-language': 'en-US,en;q=0.9',
};

interface Row { tgid: number; tdna: string; url: string; status: number | string; final_url: string; bytes: number; platform: string; players: number; with_number: number; with_photo: number; notes: string }
const out: Row[] = [];
const queue = teams.filter((t) => !only || only.has(t.tgid));
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let t = queue.shift(); t; t = queue.shift()) {
    const host = hosts.get(t.tgid);
    const row: Row = { tgid: t.tgid, tdna: t.tdna, url: '', status: '', final_url: '', bytes: 0, platform: '', players: 0, with_number: 0, with_photo: 0, notes: '' };
    if (!host) { row.notes = 'no host'; out.push(row); continue; }
    const urls = host.includes('/') ? [host] : ['/sports/football/roster/2026', '/sports/football/roster/season/2026', '/sports/football/roster'].map((p) => `https://${host}${p}`);
    for (const url of urls) {
      try {
        const r = await fetch(url, { headers, redirect: 'follow', signal: AbortSignal.timeout(45_000) });
        const html = await r.text();
        row.url = url; row.status = r.status; row.final_url = r.url; row.bytes = html.length;
        if (r.status !== 200) continue;
        writeFileSync(join(PAGES, `${t.tgid}.html`), html, 'utf8');
        const res = mod.extractRosterPage({ $: cheerio.load(html), request: { url: r.url, loadedUrl: r.url, userData: { team_name: t.tdna, tgid: t.tgid } }, input: { sport: 'football', season: '2026', adapterMode: 'auto' } });
        const players = res.players.filter((p) => p['extraction_method'] !== 'diagnostic');
        row.platform = res.platform; row.players = players.length;
        row.with_number = players.filter((p) => String(p['jersey_number'] ?? '').trim()).length;
        row.with_photo = players.filter((p) => String(p['headshot_url'] ?? '').trim()).length;
        if (players.length >= 60) break;
      } catch (e) { row.url = url; row.status = 'ERR'; row.notes = (e as Error).message.slice(0, 80); }
    }
    out.push(row);
    console.log(`${String(t.tgid).padStart(3)} ${t.tdna.padEnd(20)} ${String(row.status).padEnd(4)} ${row.platform.padEnd(22)} players=${String(row.players).padStart(3)} num=${String(row.with_number).padStart(3)} photo=${String(row.with_photo).padStart(3)} ${row.final_url}`);
  }
}));
out.sort((a, b) => a.tgid - b.tgid);
const file = join(FBS, 'config', only ? 'preflight_partial.csv' : 'preflight.csv');
const cols = Object.keys(out[0]!) as (keyof Row)[];
writeFileSync(file, [cols.join(','), ...out.map((r) => cols.map((c) => `"${String(r[c]).replace(/"/g, '""')}"`).join(','))].join('\n') + '\n');
const ok = out.filter((r) => r.players >= 60).length;
console.log(`\n${ok}/${out.length} teams with 60+ players; wrote ${file}${existsSync(PAGES) ? `; pages in ${PAGES}` : ''}`);
