// plan: PHOENIX26 (69 per team) -> 90 per team, "light refresh".
//  * every PHOENIX26 row is matched to the team's 2026 roster by name; a matched row takes only the 2026 jersey number
//    (incl. #0) and class / redshirt. Ratings, face, gear and everything else stay. Unmatched rows are kept as they are.
//  * the free rows (90 - current) take the best unmatched 2026 players of the team, by a 90-man position quota
//    scaled from PHOENIX26's own mix. A player already on another PHOENIX26 team (a transfer) is not added twice.
//  * a new player's overall sits below the team's existing players at his position; his 43 ratings, POVR, PIMP,
//    tendency and body shape are copied from a PHOENIX26 player at that position with that overall and a similar
//    build (the "donor"), so every new rating line is one PHOENIX26 itself uses. Gear and appearance come from a
//    team-mate at the position (the "template", copied by addPlayer); the face is picked by faces.py.
// Writes fbs2026/plan/{plan.json, matches.csv, unmatched_existing.csv, adds.csv, team_summary.csv}.
// Usage (from football-sim-project): npx tsx <Rosters>/fbs2026/tools/plan.ts
import { readFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { parseTdb } from '../../tools/src/lib/tdb.ts';
import { nameKeys, normName, stripSuffix, firstNameAlias } from '../../tools/src/parse.ts';
import { compatRank } from '../../tools/src/positions.ts';
import { playerSort, type Player } from '../../tools/src/normalize.ts';
import { writeCsvObjects, writeJson } from '../../tools/src/report.ts';
import { PHOENIX_USR, DONOR_FIELDS } from './common.ts';

const FBS = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(FBS, 'plan');
mkdirSync(OUT, { recursive: true });
const ROWS = 90, OLD_STRIDE = 70;


interface Row { idx: number; pgid: number; tgid: number; ppos: number; povr: number; first: string; last: string; pyea: number; prsd: number; pjen: number; phgt: number; pwgt: number; keys: Set<string>; vals: Record<string, number> }

const file = parseTdb(new Uint8Array(readFileSync(PHOENIX_USR)));
const play = file.table('PLAY');
const rows: Row[] = [];
for (let i = 0; i < play.recordCount; i++) {
  const g = (f: string) => Number(play.get(i, f));
  const first = String(play.get(i, 'PFNA')), last = String(play.get(i, 'PLNA'));
  const vals: Record<string, number> = {}; for (const f of DONOR_FIELDS) vals[f] = g(f);
  rows.push({ idx: i, pgid: g('PGID'), tgid: g('TGID'), ppos: g('PPOS'), povr: g('POVR'), first, last, pyea: g('PYEA'), prsd: g('PRSD'), pjen: g('PJEN'), phgt: g('PHGT'), pwgt: g('PWGT'), keys: nameKeys(first, last), vals });
}
const teams = JSON.parse(readFileSync(join(FBS, 'config', 'phx_teams.json'), 'utf8')) as { tgid: number; tdna: string }[];
const players = JSON.parse(readFileSync(join(FBS, 'normalized', 'players.json'), 'utf8')) as Player[];

// ---- 1. match existing rows to 2026 players, per team
const byTeamRows = new Map<number, Row[]>(); for (const r of rows) byTeamRows.set(r.tgid, [...(byTeamRows.get(r.tgid) ?? []), r]);
const byTeamPlayers = new Map<number, Player[]>(); for (const p of players) byTeamPlayers.set(p.tgid, [...(byTeamPlayers.get(p.tgid) ?? []), p]);
const matchOf = new Map<number, { p: Player; how: string }>(); // row pgid -> player
const matchedPlayer = new Set<string>();
const lastKey = (s: string) => normName(stripSuffix(s));
for (const t of teams) {
  const rs = byTeamRows.get(t.tgid) ?? [], ps = byTeamPlayers.get(t.tgid) ?? [];
  const byKey = new Map<string, Player[]>(); for (const p of ps) for (const k of p.keys) byKey.set(k, [...(byKey.get(k) ?? []), p]);
  const score = (r: Row, p: Player) => (compatRank(r.ppos, p.cands) === Infinity ? 50 : compatRank(r.ppos, p.cands)) + (p.phgt !== null ? Math.abs(p.phgt - r.phgt) / 3 : 2);
  const proposals: { r: Row; p: Player; how: string; s: number }[] = [];
  for (const r of rs) {
    const exact = new Set<Player>(); for (const k of r.keys) for (const p of byKey.get(k) ?? []) exact.add(p);
    let cands = [...exact], how = 'name';
    if (!cands.length) { cands = ps.filter((p) => lastKey(p.rawLast) === lastKey(r.last) && firstNameAlias(p.rawFirst, r.first)); how = 'alias'; }
    for (const p of cands) proposals.push({ r, p, how, s: score(r, p) + (how === 'alias' ? 5 : 0) });
  }
  proposals.sort((a, b) => a.s - b.s || a.r.pgid - b.r.pgid);
  for (const pr of proposals) { if (matchOf.has(pr.r.pgid) || matchedPlayer.has(pr.p.id)) continue; matchOf.set(pr.r.pgid, { p: pr.p, how: pr.how }); matchedPlayer.add(pr.p.id); }
}
// a 2026 player who is an unmatched PHOENIX26 row on another team (transferred) is not added again
const otherTeam = new Map<string, number>(); for (const r of rows) if (!matchOf.has(r.pgid)) for (const k of r.keys) otherTeam.set(k, r.tgid);

// ---- 2. quotas, donors
const POS_N: Record<number, number> = {}; for (const r of rows) POS_N[r.ppos] = (POS_N[r.ppos] ?? 0) + 1;
const QUOTA: Record<number, number> = {}; for (const [p, n] of Object.entries(POS_N)) QUOTA[Number(p)] = Math.round((n / teams.length) * ROWS / OLD_STRIDE * 70 / 69);
QUOTA[2] = Math.max(QUOTA[2] ?? 0, 1); // keep a fullback where the 2026 roster lists one
const donorsByPos = new Map<number, Row[]>(); for (const r of rows) donorsByPos.set(r.ppos, [...(donorsByPos.get(r.ppos) ?? []), r]);
const pct = (xs: number[], q: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]!; };
// new players stay between PHOENIX26's 5th percentile at the position (minus 3) and its median
const FLOOR: Record<number, number> = {}, CAP: Record<number, number> = {};
for (const [p, l] of donorsByPos) { FLOOR[p] = Math.max(40, pct(l.map((r) => r.povr), 0.05) - 3); CAP[p] = pct(l.map((r) => r.povr), 0.5); }
const donorUse = new Map<number, number>();
const hash = (s: string) => createHash('sha1').update(s).digest().readUInt32BE(0);

function pickDonor(ppos: number, target: number, phgt: number, pwgt: number, seed: string): Row {
  const list = donorsByPos.get(ppos)!;
  for (let spread = 0; spread <= 15; spread++) {
    const c = list.filter((r) => Math.abs(r.povr - target) <= spread);
    if (!c.length) continue;
    c.sort((a, b) => (Math.abs(a.phgt - phgt) * 2 + Math.abs(a.pwgt - pwgt) / 4 + (donorUse.get(a.pgid) ?? 0) * 3 + Math.abs(a.povr - target) * 4) - (Math.abs(b.phgt - phgt) * 2 + Math.abs(b.pwgt - pwgt) / 4 + (donorUse.get(b.pgid) ?? 0) * 3 + Math.abs(b.povr - target) * 4) || (hash(seed + a.pgid) - hash(seed + b.pgid)));
    const d = c[0]!; donorUse.set(d.pgid, (donorUse.get(d.pgid) ?? 0) + 1); return d;
  }
  throw new Error(`no donor at ${ppos}`);
}

// candidate PPOS for a player, in his own order; generic groups resolve to the side the team needs
function pposChoices(p: Player): number[] {
  const c = p.cands.filter((x) => x !== 24 && x <= 20);
  if (p.family === 'DL' && p.lb !== null) return p.lb >= 285 ? [12, 10, 11] : [10, 11, 12];
  return c;
}
const NUMBER_RANGES: Record<number, [number, number][]> = {
  0: [[1, 19]], 1: [[20, 49], [1, 19]], 2: [[30, 49]], 3: [[1, 19], [80, 89]], 4: [[80, 89], [40, 49]], 5: [[50, 79]], 6: [[50, 79]], 7: [[50, 79]], 8: [[50, 79]], 9: [[50, 79]],
  10: [[90, 99], [40, 59]], 11: [[90, 99], [40, 59]], 12: [[90, 99], [50, 79]], 13: [[30, 59]], 14: [[30, 59]], 15: [[30, 59]], 16: [[1, 39]], 17: [[1, 49]], 18: [[1, 49]], 19: [[1, 49], [90, 99]], 20: [[1, 49], [90, 99]],
};

// ---- 3. per team: free rows -> players
interface Add { tgid: number; team: string; ppos: number; player: string; first: string; last: string; fullName: string; pjen: number; pjenSource: string; pyea: number; prsd: number; phgt: number; pwgt: number;
  target: number; donor: number; template: number; headshot: string; espnHeadshot: string; profile: string; rawPos: string }
interface Match { tgid: number; team: string; pgid: number; first: string; last: string; ppos: number; player: string; fullName: string; how: string; pjenOld: number; pjenNew: number | null; pyeaOld: number; pyeaNew: number | null; prsdOld: number; prsdNew: number | null }
const adds: Add[] = [], matches: Match[] = [], unmatched: Record<string, string | number>[] = [], summary: Record<string, string | number>[] = [];
const raw = JSON.parse(readFileSync(join(FBS, 'scrape', 'raw-dataset.json'), 'utf8')) as Record<string, unknown>[];
for (const t of teams) {
  const rs = (byTeamRows.get(t.tgid) ?? []).sort((a, b) => a.pgid - b.pgid);
  const ps = byTeamPlayers.get(t.tgid) ?? [];
  for (const r of rs) {
    const m = matchOf.get(r.pgid);
    if (!m) { unmatched.push({ tgid: t.tgid, team: t.tdna, pgid: r.pgid, first: r.first, last: r.last, ppos: r.ppos, povr: r.povr, pjen: r.pjen, pyea: r.pyea }); continue; }
    matches.push({ tgid: t.tgid, team: t.tdna, pgid: r.pgid, first: r.first, last: r.last, ppos: r.ppos, player: m.p.id, fullName: m.p.fullName, how: m.how,
      pjenOld: r.pjen, pjenNew: m.p.pjen, pyeaOld: r.pyea, pyeaNew: m.p.pyea, prsdOld: r.prsd, prsdNew: m.p.pyea === null ? null : m.p.prsd });
  }
  const free = ROWS - rs.length;
  const have: Record<number, number> = {}; for (const r of rs) have[r.ppos] = (have[r.ppos] ?? 0) + 1;
  const pool = ps.filter((p) => !matchedPlayer.has(p.id) && p.family !== 'UNK' && p.family !== 'ATH' && p.family !== 'LS' && pposChoices(p).length && !p.keys.some((k) => otherTeam.has(k) && otherTeam.get(k) !== t.tgid)).sort(playerSort);
  const chosen: { p: Player; ppos: number }[] = [];
  const used = new Set<string>();
  // a position the team has nobody at in PHOENIX26 is not one its scheme uses (many play an MLB / ROLB in the LOLB
  // slot): nobody is added there, else the depth chart would start a backup-rated newcomer
  const usedPos = new Set(rs.map((r) => r.ppos));
  const need = (pp: number) => (usedPos.has(pp) ? (QUOTA[pp] ?? 0) - (have[pp] ?? 0) : -99);
  for (const pass of [0, 1, 2]) {
    for (const p of pool) {
      if (chosen.length >= free) break;
      if (used.has(p.id)) continue;
      const opts = pposChoices(p).filter((pp) => usedPos.has(pp));
      if (!opts.length) continue;
      const best = [...opts].sort((a, b) => need(b) - need(a) || opts.indexOf(a) - opts.indexOf(b))[0]!;
      const ok = pass === 0 ? need(best) > 0 : pass === 1 ? need(best) > -2 : true;
      if (!ok) continue;
      used.add(p.id); chosen.push({ p, ppos: best }); have[best] = (have[best] ?? 0) + 1;
    }
  }
  // targets: below the team's existing players at the position
  const taken = new Set(rs.map((r) => r.pjen));
  const atPos: Record<number, number> = {};
  for (const { p, ppos } of chosen.sort((a, b) => a.ppos - b.ppos || playerSort(a.p, b.p))) {
    const k = atPos[ppos] = (atPos[ppos] ?? -1) + 1;
    const own = rs.filter((r) => r.ppos === ppos).map((r) => r.povr);
    const fam = rs.filter((r) => compatRank(ppos, [r.ppos]) !== Infinity).map((r) => r.povr);
    const low = own.length ? Math.min(...own) : fam.length ? Math.min(...fam) - 2 : pct(donorsByPos.get(ppos)!.map((r) => r.povr), 0.1);
    const jitter = hash(p.id) % 3;
    const classAdj = p.pyea === 0 ? 2 : p.pyea === 1 ? 1 : 0;
    const target = Math.max(FLOOR[ppos] ?? 40, Math.min(low - 1, CAP[ppos] ?? 99, low - 1 - k - classAdj - jitter));
    const phgt = p.phgt ?? Math.round(donorsByPos.get(ppos)!.reduce((s, r) => s + r.phgt, 0) / donorsByPos.get(ppos)!.length);
    const pwgt = p.pwgt ?? Math.round(donorsByPos.get(ppos)!.reduce((s, r) => s + r.pwgt, 0) / donorsByPos.get(ppos)!.length);
    const donor = pickDonor(ppos, target, phgt, pwgt, p.id);
    const tplList = rs.filter((r) => r.ppos === ppos).sort((a, b) => a.povr - b.povr);
    const template = (tplList[0] ?? rs.filter((r) => compatRank(ppos, [r.ppos]) !== Infinity).sort((a, b) => a.povr - b.povr)[0] ?? rs[0]!).pgid;
    let pjen = p.pjen, src = 'roster';
    if (pjen === null) {
      src = 'assigned';
      for (const [a, b] of NUMBER_RANGES[ppos] ?? [[1, 99]]) { for (let n = a; n <= b && pjen === null; n++) if (!taken.has(n)) pjen = n; if (pjen !== null) break; }
      pjen ??= 99;
    }
    taken.add(pjen);
    const rr = raw[p.src] ?? {};
    adds.push({ tgid: t.tgid, team: t.tdna, ppos, player: p.id, first: p.gameFirst, last: p.gameLast, fullName: p.fullName, pjen, pjenSource: src, pyea: p.pyea ?? 0, prsd: p.prsd ?? 0, phgt, pwgt,
      target: donor.povr, donor: donor.pgid, template, headshot: p.headshotUrl, espnHeadshot: String(rr['espn_headshot_url'] ?? ''), profile: p.profileUrl, rawPos: p.rawPos });
  }
  const mt = matches.filter((m) => m.tgid === t.tgid).length;
  summary.push({ tgid: t.tgid, team: t.tdna, phoenix_rows: rs.length, scraped: ps.length, matched: mt, match_rate: (mt / rs.length).toFixed(2), unmatched_existing: rs.length - mt, free, added: chosen.length, final_rows: rs.length + chosen.length,
    pool_left: pool.length - chosen.length });
}

const S = (v: unknown) => (v === null || v === undefined ? '' : (v as string | number));
writeJson(join(OUT, 'plan.json'), { phoenix: PHOENIX_USR, phoenixSha256: createHash('sha256').update(readFileSync(PHOENIX_USR)).digest('hex'), rows: ROWS, matches, adds });
writeCsvObjects(join(OUT, 'matches.csv'), matches.map((m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, S(v)]))));
writeCsvObjects(join(OUT, 'unmatched_existing.csv'), unmatched);
writeCsvObjects(join(OUT, 'adds.csv'), adds.map((a) => Object.fromEntries(Object.entries(a).map(([k, v]) => [k, S(v)]))));
writeCsvObjects(join(OUT, 'team_summary.csv'), summary);
const numChanged = matches.filter((m) => m.pjenNew !== null && m.pjenNew !== m.pjenOld).length;
const yearChanged = matches.filter((m) => m.pyeaNew !== null && m.pyeaNew !== m.pyeaOld).length;
const short = summary.filter((s) => Number(s['final_rows']) < ROWS);
console.log(`matched ${matches.length}/${rows.length} PHOENIX26 rows (${matches.filter((m) => m.how === 'alias').length} by nickname); numbers to change ${numChanged} (#0: ${matches.filter((m) => m.pjenNew === 0).length}), class/year to change ${yearChanged}`);
console.log(`added ${adds.length} players (${adds.filter((a) => a.pjenSource === 'assigned').length} without a listed number); teams under ${ROWS}: ${short.map((s) => `${s['team']} ${s['final_rows']}`).join(', ') || 'none'}`);
const lowMatch = summary.filter((s) => Number(s['match_rate']) < 0.5);
console.log(`teams under 50% matched: ${lowMatch.map((s) => `${s['team']} ${s['match_rate']}`).join(', ') || 'none'}`);
const tg: Record<string, number> = {}; for (const a of adds) tg[a.target] = (tg[a.target] ?? 0) + 1;
console.log(`new-player overall spread: ${JSON.stringify(tg)}`);
