// Poll ranks for TEAM.TCRK (coaches) and TEAM.TMRK (media) as permutations of 1..126 over the PHOENIX26 teams:
// the poll's top 25, then "others receiving votes" by points, then every other team by ESPN FPI. Teams outside
// PHOENIX26 (Liberty etc.) are skipped, so the ranks below them move up. Source: ESPN rankings + FPI (cached).
// Writes fbs2026/polls/team_ranks.csv (tgid, team, coaches_rank, ap_rank, fpi_rank, poll_note).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeCsvObjects } from '../../tools/src/report.ts';

const FBS = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(FBS, 'polls'); mkdirSync(DIR, { recursive: true });
const refresh = process.argv.includes('--refresh');
async function get(url: string, file: string): Promise<any> {
  const p = join(DIR, file);
  if (!refresh && existsSync(p)) return JSON.parse(readFileSync(p, 'utf8'));
  const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const j = await r.json(); writeFileSync(p, JSON.stringify(j)); return j;
}
const espnTeams = JSON.parse(readFileSync(join(FBS, 'config', 'espn_teams.json'), 'utf8')) as { tgid: number; tdna: string; espn_id: string }[];
const byEspn = new Map(espnTeams.map((t) => [t.espn_id, t]));
const rk = await get('https://site.api.espn.com/apis/site/v2/sports/football/college-football/rankings', 'espn_rankings.json');
const fpi = await get('https://sports.core.api.espn.com/v2/sports/football/leagues/college-football/seasons/2026/powerindex?limit=300', 'espn_fpi.json');
const fpiRank = new Map<string, number>();
for (const it of fpi.items) { const id = String(it.team.$ref).match(/teams\/(\d+)/)![1]!; const r = it.predictives.find((p: any) => p.name === 'fpirank')?.value; if (r) fpiRank.set(id, Number(r)); }

function order(pollName: RegExp): { ids: string[]; label: string } {
  const poll = rk.rankings.find((r: any) => pollName.test(r.name));
  if (!poll) throw new Error(`no poll ${pollName}`);
  const top = [...poll.ranks].sort((a: any, b: any) => a.current - b.current).map((x: any) => String(x.team.id));
  const others = [...(poll.others ?? [])].sort((a: any, b: any) => b.points - a.points).map((x: any) => String(x.team.id));
  const seen = new Set([...top, ...others]);
  const rest = espnTeams.map((t) => t.espn_id).filter((id) => !seen.has(id)).sort((a, b) => (fpiRank.get(a) ?? 999) - (fpiRank.get(b) ?? 999));
  const ids = [...top, ...others, ...rest].filter((id) => byEspn.has(id));
  return { ids, label: `${poll.name} ${poll.occurrence?.displayValue ?? ''} (${poll.date ?? ''})` };
}
const coaches = order(/Coaches/), ap = order(/^AP/);
if (coaches.ids.length !== espnTeams.length || ap.ids.length !== espnTeams.length) throw new Error('rank lists do not cover every team');
const cRank = new Map(coaches.ids.map((id, i) => [id, i + 1])), aRank = new Map(ap.ids.map((id, i) => [id, i + 1]));
const rows = espnTeams.map((t) => ({ tgid: t.tgid, team: t.tdna, coaches_rank: cRank.get(t.espn_id)!, ap_rank: aRank.get(t.espn_id)!, fpi_rank: fpiRank.get(t.espn_id) ?? '' })).sort((a, b) => a.ap_rank - b.ap_rank);
writeCsvObjects(join(DIR, 'team_ranks.csv'), rows);
console.log(`${coaches.label}; ${ap.label}\nAP top 10 as written: ${rows.slice(0, 10).map((r) => `${r.ap_rank} ${r.team}`).join(', ')}`);
