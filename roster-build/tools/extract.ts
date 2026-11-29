// extract + normalize for the PHOENIX26 FBS build.
// 1. raw rows: the actor's own extractor on each saved roster page (scrape/pages/<tgid>.html, from preflight.ts), or
//    the ESPN roster for teams whose school page cannot be read (ESPN_ONLY). Rows without a headshot take ESPN's
//    headshot when the name matches; every row also carries espn_headshot_url as a second photo for the face step.
// 2. the FCS normalizeRows (staff filter, dedupe, parse, flags) -> normalized/players.json + players.csv + team_counts.csv
// Usage (from football-sim-project): npx tsx <Rosters>/fbs2026/tools/extract.ts
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { normalizeRows, type RawRow } from '../../tools/src/normalize.ts';
import { normName, parseClass } from '../../tools/src/parse.ts';
import { mapSitePosition } from '../../tools/src/positions.ts';
import { writeCsvObjects } from '../../tools/src/report.ts';

const FBS = join(dirname(fileURLToPath(import.meta.url)), '..');
const ACTOR = join(FBS, '..', 'actor');
const PAGES = join(FBS, 'scrape', 'pages');
const ESPN = join(FBS, 'scrape', 'espn');
const NORM = join(FBS, 'normalized');
mkdirSync(NORM, { recursive: true });

export const ESPN_ONLY = new Set([6, 104]); // Arkansas (WordPress page with no numbers or photos), Utah State (client-rendered)

const teams = JSON.parse(readFileSync(join(FBS, 'config', 'phx_teams.json'), 'utf8')) as { tgid: number; tdna: string }[];
const preflight = new Map<number, string>();
{
  const lines = readFileSync(join(FBS, 'config', 'preflight.csv'), 'utf8').trim().split(/\r?\n/);
  const head = lines[0]!.split(',');
  for (const l of lines.slice(1)) { const cells = [...l.matchAll(/"((?:[^"]|"")*)"/g)].map((m) => m[1]!.replace(/""/g, '"')); const r = Object.fromEntries(head.map((h, i) => [h, cells[i] ?? ''])); preflight.set(Number(r['tgid']), r['final_url'] || r['url']!); }
  if (existsSync(join(FBS, 'config', 'preflight_partial.csv'))) {
    const pl = readFileSync(join(FBS, 'config', 'preflight_partial.csv'), 'utf8').trim().split(/\r?\n/);
    for (const l of pl.slice(1)) { const cells = [...l.matchAll(/"((?:[^"]|"")*)"/g)].map((m) => m[1]!.replace(/""/g, '"')); const r = Object.fromEntries(head.map((h, i) => [h, cells[i] ?? ''])); if (Number(r['players']) > 0) preflight.set(Number(r['tgid']), r['final_url'] || r['url']!); }
  }
}

const require = createRequire(join(ACTOR, 'package.json'));
const cheerio = require('cheerio') as { load: (html: string) => unknown };
const mod = (await import(pathToFileURL(join(ACTOR, 'src', 'extractors.js')).href)) as { extractRosterPage: (a: unknown) => { players: Record<string, unknown>[]; platform: string } };

interface EspnAthlete { fullName: string; firstName: string; lastName: string; jersey?: string; position?: { abbreviation: string }; height?: number; weight?: number; experience?: { abbreviation?: string; displayValue?: string; years?: number }; headshot?: { href: string }; birthPlace?: { displayText?: string }; id: string }
function espnRoster(tgid: number): EspnAthlete[] {
  const f = join(ESPN, `roster_${tgid}.json`);
  if (!existsSync(f)) return [];
  const j = JSON.parse(readFileSync(f, 'utf8'));
  return (j.athletes ?? []).flatMap((g: { items: EspnAthlete[] }) => g.items);
}
const ESPN_CLASS: Record<string, string> = { FR: 'Freshman', SO: 'Sophomore', JR: 'Junior', SR: 'Senior' };

const raw: RawRow[] = [];
const stats: Record<string, string | number>[] = [];
for (const t of teams) {
  const espn = espnRoster(t.tgid);
  const espnByName = new Map<string, EspnAthlete[]>();
  for (const a of espn) { const k = normName(a.fullName); espnByName.set(k, [...(espnByName.get(k) ?? []), a]); }
  let rows: Record<string, unknown>[] = [];
  let source = '';
  if (ESPN_ONLY.has(t.tgid)) {
    source = 'espn';
    rows = espn.map((a) => ({
      team_name: t.tdna, season: '2026', full_name: a.fullName, first_name: a.firstName, last_name: a.lastName,
      jersey_number: a.jersey ?? '', position: a.position?.abbreviation ?? '',
      height: a.height ? `${Math.floor(a.height / 12)}-${a.height % 12}` : '', weight: a.weight ? String(a.weight) : '',
      class_year: ESPN_CLASS[a.experience?.abbreviation ?? ''] ?? a.experience?.displayValue ?? '',
      hometown: a.birthPlace?.displayText ?? '', player_profile_url: `https://www.espn.com/college-football/player/_/id/${a.id}`,
      headshot_url: a.headshot?.href ?? '', headshot_confidence: a.headshot?.href ? 'high' : '', extraction_method: 'espn_roster',
    }));
  } else {
    const file = join(PAGES, `${t.tgid}.html`);
    const url = preflight.get(t.tgid);
    if (!existsSync(file) || !url) { stats.push({ tgid: t.tgid, team: t.tdna, source: 'none', rows: 0, photo_from_espn: 0 }); continue; }
    source = 'site';
    const res = mod.extractRosterPage({ $: cheerio.load(readFileSync(file, 'utf8')), request: { url, loadedUrl: url, userData: { team_name: t.tdna, tgid: t.tgid } }, input: { sport: 'football', season: '2026', adapterMode: 'auto' } });
    rows = res.players.filter((p) => p['extraction_method'] !== 'diagnostic');
  }
  let filled = 0;
  for (const r of rows) {
    const hit = espnByName.get(normName(String(r['full_name'] ?? '')));
    const a = hit && hit.length === 1 ? hit[0]! : undefined;
    r['espn_headshot_url'] = a?.headshot?.href ?? '';
    r['espn_id'] = a?.id ?? '';
    r['espn_class'] = a ? (ESPN_CLASS[a.experience?.abbreviation ?? ''] ?? a.experience?.displayValue ?? '') : '';
    r['espn_position'] = a?.position?.abbreviation ?? '';
    if (!String(r['headshot_url'] ?? '').trim() && a?.headshot?.href) { r['headshot_url'] = a.headshot.href; r['headshot_confidence'] = 'espn'; filled++; }
    r['team_name'] = t.tdna;
    raw.push(r as RawRow);
  }
  stats.push({ tgid: t.tgid, team: t.tdna, source, rows: rows.length, photo_from_espn: filled });
}
writeFileSync(join(FBS, 'scrape', 'raw-dataset.json'), JSON.stringify(raw));
writeCsvObjects(join(FBS, 'scrape', 'extract_stats.csv'), stats);

const teamByName = new Map<string, { tgid: number; tdna: string }>();
for (const t of teams) { teamByName.set(t.tdna, t); teamByName.set(normName(t.tdna), t); }
const { players, issues, suspects } = normalizeRows(raw, teamByName, 'strip');
// classes and positions the school page leaves unreadable: ESPN's (same player by name), else a rule
const LATE_YEAR = /\b(fifth|sixth|seventh|5th|6th|7th|8th)\b|post-?bacc|grad/i;
const POS_RULE: Record<string, string> = { SN: 'LS', SB: 'RB', NICK: 'CB', NK: 'CB', NIC: 'CB', NI: 'CB', VIPER: 'LB', SA: 'S', ER: 'DE', E: 'DE', SPR: 'LB', '$B': 'S', 'MINER BACK': 'S', 'OFFENSE LINEMAN': 'OL', R: 'RB', W: 'WR', D: 'DL' };
let classFixed = 0, posFixed = 0;
for (const p of players) {
  const r = raw[p.src]!;
  if (p.pyea === null) {
    const e = parseClass(String(r['espn_class'] ?? ''));
    if (e.pyea !== null) { p.pyea = e.pyea; p.prsd = e.prsd; p.flags.push('class_from_espn'); classFixed++; }
    else if (LATE_YEAR.test(p.classRaw)) { p.pyea = 3; p.prsd = 2; p.flags.push('class_late_year'); classFixed++; }
  }
  if (p.family === 'UNK' || !p.cands.length) {
    const viaEspn = mapSitePosition(String(r['espn_position'] ?? ''));
    const viaRule = mapSitePosition(POS_RULE[p.rawPos.toUpperCase().trim()] ?? '');
    const m = viaEspn.family !== 'UNK' && viaEspn.cands.length ? viaEspn : viaRule;
    if (m.family !== 'UNK' && m.cands.length) { p.cands = m.cands; p.family = m.family; p.spec = m.spec; p.flags.push(m === viaEspn ? 'pos_from_espn' : 'pos_rule'); posFixed++; }
  }
}
console.log(`fixed ${classFixed} classes and ${posFixed} positions from ESPN / rules`);
writeFileSync(join(NORM, 'players.json'), JSON.stringify(players));
writeCsvObjects(join(NORM, 'issues.csv'), issues as unknown as Record<string, string | number>[], ['tgid', 'team', 'src', 'full_name', 'kind', 'detail']);
writeCsvObjects(join(NORM, 'staff_suspects.csv'), suspects as unknown as Record<string, string | number>[], ['tgid', 'team', 'src', 'full_name', 'kind', 'detail']);
writeCsvObjects(join(NORM, 'players.csv'), players.map((p) => ({
  id: p.id, tgid: p.tgid, team: p.team, full_name: p.fullName, game_first: p.gameFirst, game_last: p.gameLast, site_position: p.rawPos, cands: p.cands.join('/'), family: p.family,
  class_raw: p.classRaw, pyea: p.pyea, prsd: p.prsd, phgt: p.phgt, pwgt: p.pwgt, pjen: p.pjen, hometown: p.hometown, previous_school: p.previousSchool, headshot_url: p.headshotUrl, flags: p.flags.join(' '),
})));
const counts = teams.map((t) => { const ps = players.filter((p) => p.tgid === t.tgid); return { tgid: t.tgid, team: t.tdna, players: ps.length, jersey: ps.filter((p) => p.pjen !== null).length, cls: ps.filter((p) => p.pyea !== null).length, pos: ps.filter((p) => p.family !== 'UNK').length, height: ps.filter((p) => p.phgt !== null).length, weight: ps.filter((p) => p.pwgt !== null).length, photo: ps.filter((p) => p.hasHeadshot).length }; });
writeCsvObjects(join(NORM, 'team_counts.csv'), counts);
const kinds: Record<string, number> = {}; for (const i of issues) kinds[i.kind] = (kinds[i.kind] ?? 0) + 1;
console.log(`raw ${raw.length} rows; players ${players.length} on ${new Set(players.map((p) => p.tgid)).size} teams; issues ${JSON.stringify(kinds)}`);
const low = counts.filter((c) => c.players < 90 || c.photo < c.players * 0.8 || c.cls < c.players * 0.9 || c.pos < c.players * 0.95);
console.log(`teams to look at:\n${low.map((c) => `  ${c.tgid} ${c.team}: ${JSON.stringify(c)}`).join('\n') || '  none'}`);
const unknownPos: Record<string, number> = {}; for (const p of players) if (p.family === 'UNK') unknownPos[p.rawPos] = (unknownPos[p.rawPos] ?? 0) + 1;
console.log(`unknown positions: ${JSON.stringify(unknownPos)}`);
const unknownClass: Record<string, number> = {}; for (const p of players) if (p.pyea === null) unknownClass[p.classRaw] = (unknownClass[p.classRaw] ?? 0) + 1;
console.log(`unknown classes: ${JSON.stringify(unknownClass)}`);
