# gen_plan.py (1.0.1): the duplicate-player plan, computed from the 1.0.0 roster (read only).
#   ROSTERS_DIR=<roster pipeline folder> python -I gen_plan.py <play.tsv> <team.tsv> <duplicates.tsv> <out dir>
# play.tsv / team.tsv: export.mts of the 1.0.0 save. ROSTERS_DIR holds fbs2026 (plan/, normalized/, scrape/) and 2026/normalized.
# Per case (duplicates.tsv: 52 cases on 41 teams; why the two rows are one player: its why / evidence_url columns):
#   KEEP     the PHOENIX26 row of the real player: NOT touched (every cell stays as 1.0.0 has it).
#   REPLACE  the other copy's slot becomes a generated player. PGID, slot, position (PPOS), class (PYEA), redshirt (PRSD), gear
#            and every cell not listed here stay as the slot has them, so team sizes, position counts and the depth chart
#            (DCHT points at the PGID) do not change. Set:
#              ratings + POVR + PIMP + PTEN + body shape: copied from a PHOENIX26 player at the same position on another team
#                (the PHX26-90 build's donor rule, plan.ts pickDonor), overall = the replaced row's overall (same rating band);
#                no donor whose rating set is already on this team
#              height / weight: from a player at the position on the same team whose size is typical for the position
#                (10th-90th percentile of the whole roster; conference team-mates if the team has < 3 such players)
#              face PGHE + hair PHCL: from a player of the same position group on the same team (never from a name; not the
#                face of either copy of the real player; the default face 1 only if the group has nothing else)
#              hometown RCHD: from a team-mate
#              jersey: unused on the team, in plan.ts' number ranges for the position
#              name: a first name and a surname from two different 2026 FBS roster-page players; the full name is on no
#                roster row and no 2026 page; the surname is not on the team; no roster row has the same or a one-letter-off
#                surname with a compatible first name
# Deterministic (hash seeds). Writes plan.json (every cell set, with the before values pass.mts asserts) and changes.tsv.
import csv, json, sys, re, hashlib, collections, unicodedata, os
PLAY, TEAMF, CASES, OUTD = sys.argv[1:5]
F = os.environ['ROSTERS_DIR'].replace('\\', '/').rstrip('/') + '/'
RATING = ['PSPD','PSTR','PAGI','PACC','PAWR','PBTK','PTRK','PESV','PBCV','PSAR','PSMV','PJMV','PCAR','PCTH','SPCT','TRAF','PRTR','PJMP','PTHP','PTHA','PTAK','PHIT','PPMV','PFMV','PBSH','PPRS','PPRC','PMCV','PZCV','PYRS','RELS','PPBK','PPBF','PPBS','PRBK','PBFW','PRBS','PIBL','PKPR','PKAC','PKRT','PSTA','PINJ']
BODY = ['BSAA','BSBA','BSCA','BSFA','BSGA','BSPA','BSSA','BSTA','BSWA','BSAT','BSBT','BSCT','BSFT','BSGT','BSPT','BSST','BSTT','BSWT']
DONOR = RATING + ['POVR', 'PIMP', 'PTEN'] + BODY
POS = ['QB','HB','FB','WR','TE','LT','LG','C','RG','RT','LE','RE','DT','LOLB','MLB','ROLB','CB','FS','SS','K','P']
GRP = {0:'QB',1:'RB',2:'RB',3:'WR',4:'TE',5:'OL',6:'OL',7:'OL',8:'OL',9:'OL',10:'DL',11:'DL',12:'DL',13:'LB',14:'LB',15:'LB',16:'DB',17:'DB',18:'DB',19:'K',20:'K'}
CLS = ['FR','SO','JR','SR']
NUMBER_RANGES = {0: [[1, 19]], 1: [[20, 49], [1, 19]], 2: [[30, 49]], 3: [[1, 19], [80, 89]], 4: [[80, 89], [40, 49]], 5: [[50, 79]], 6: [[50, 79]], 7: [[50, 79]], 8: [[50, 79]], 9: [[50, 79]],
  10: [[90, 99], [40, 59]], 11: [[90, 99], [40, 59]], 12: [[90, 99], [50, 79]], 13: [[30, 59]], 14: [[30, 59]], 15: [[30, 59]], 16: [[1, 39]], 17: [[1, 49]], 18: [[1, 49]], 19: [[1, 49], [90, 99]], 20: [[1, 49], [90, 99]]}
rows = list(csv.DictReader(open(PLAY, encoding='utf-8'), delimiter='\t'))
NUMF = [k for k in rows[0] if k not in ('idx', 'team', 'PFNA', 'PLNA')]
for r in rows:
    for k in NUMF: r[k] = int(r[k])
byp = {r['PGID']: r for r in rows}
cgid = {int(t['TGID']): int(t['CGID']) for t in csv.DictReader(open(TEAMF, encoding='utf-8'), delimiter='\t')}
def H(s): return int.from_bytes(hashlib.sha1(('CFBR-101|' + s).encode()).digest()[:8], 'big')
def strip(s): return ''.join(c for c in unicodedata.normalize('NFKD', s) if not unicodedata.combining(c))
def ln(s):
    s = strip(s).lower(); s = re.sub(r'\s*\d+$', '', s); s = re.sub(r'[\s.,]+(jr|sr|ii|iii|iv|v)\.?$', '', s); return re.sub(r'[^a-z]', '', s)
def fn(s): return re.sub(r'[^a-z]', '', strip(s).lower())
def full(a, b): return fn(a) + '|' + ln(b)
# ---- provenance (PHX26-90 build plan): M matched PHOENIX26 row, K kept PHOENIX26 row, A added 2026 page player
plan = {}
for r in csv.DictReader(open(F + 'fbs2026/plan/matches.csv', encoding='utf-8')): plan[(r['team'], r['first'], r['last'])] = 'M'
for r in csv.DictReader(open(F + 'fbs2026/plan/adds.csv', encoding='utf-8')): plan.setdefault((r['team'], r['first'], r['last']), 'A')
for r in csv.DictReader(open(F + 'fbs2026/plan/unmatched_existing.csv', encoding='utf-8')): plan.setdefault((r['team'], r['first'], r['last']), 'K')
for r in rows: r['prov'] = plan.get((r['team'], r['PFNA'], r['PLNA']), 'X')
assert not [r for r in rows if r['prov'] == 'X'], 'rows without provenance'
# ---- cases
cases = list(csv.DictReader(open(CASES, encoding='utf-8'), delimiter='\t'))
work = []
for c in cases:
    keep, rep = byp[int(c['keep_pgid'])], byp[int(c['replace_pgid'])]
    assert keep['TGID'] == rep['TGID'] == int(c['tgid']) and keep['team'] == c['team'], c['case']
    assert keep['prov'] in ('M', 'K'), c['case']
    work.append(dict(case=c['case'], keep=keep, rep=rep, decision=c['why'], url=c['evidence_url']))
case_pg = {w['keep']['PGID'] for w in work} | {w['rep']['PGID'] for w in work}
_rp = [w['rep']['PGID'] for w in work]; assert len(set(_rp)) == len(_rp) == 52 and not set(_rp) & {w['keep']['PGID'] for w in work}
# ---- name universe + pools
taken_full = {full(r['PFNA'], r['PLNA']) for r in rows}
pool_first, pool_last = [], []
def clean_name(x, mx):
    if not (2 <= len(x) <= mx) or not re.fullmatch(r"[A-Z][A-Za-z]*(?:['-][A-Z]?[a-z]+)?", x): return False
    if re.search(r"(Jr|Sr|II|III|IV)$", x): return False
    if any(x[i].islower() and x[i + 1].isupper() and i >= 3 for i in range(len(x) - 1)): return False
    return True
for path in (F + 'fbs2026/normalized/players.csv', F + '2026/normalized/players.csv'):
    for p in csv.DictReader(open(path, encoding='utf-8')):
        taken_full.add(full(p['game_first'], p['game_last']))
        if 'fbs2026' in path:
            f, l = p['game_first'].strip(), re.sub(r'\s+(Jr\.?|Sr\.?|II|III|IV|V)$', '', p['game_last'].strip())
            if clean_name(f, 11) and not re.fullmatch(r'[A-Z]{1,3}', f): pool_first.append(f)
            if clean_name(l, 13): pool_last.append(l)
for x in json.load(open(F + 'fbs2026/scrape/raw-dataset.json', encoding='utf-8')):
    taken_full.add(full(x.get('first_name') or '', x.get('last_name') or ''))
pool_first = sorted(set(pool_first)); pool_last = sorted(set(pool_last))
# a generated name may not look like anyone on the roster: no row with the same or a one-letter-off surname and a compatible
# first name (the duplicate scan's own name rules)
def ed(a, b):
    if abs(len(a) - len(b)) > 3: return 9
    p = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        c = [i]
        for j, cb in enumerate(b, 1): c.append(min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (ca != cb)))
        p = c
    return p[-1]
def first_compat(a, b):
    a, b = fn(a), fn(b)
    if not a or not b: return False
    if a == b or a.startswith(b) or b.startswith(a): return True
    if min(len(a), len(b)) >= 4 and ed(a, b) <= 2: return True
    if (len(a) <= 2 or len(b) <= 2) and a[0] == b[0]: return True
    return a in b or b in a
firsts_by_last = collections.defaultdict(set)
for r in rows: firsts_by_last[ln(r['PLNA'])].add(r['PFNA'])
def looks_like_someone(f1, l1):
    L = ln(l1)
    for last, firsts in firsts_by_last.items():
        if (last == L or (min(len(last), len(L)) >= 4 and ed(last, L) <= 1)) and any(first_compat(f1, x) for x in firsts): return True
    return False
# ---- teams, donors
team_rows = collections.defaultdict(list)
for r in rows: team_rows[r['TGID']].append(r)
def neighbours(g):
    n = [t for t in team_rows if t != g and cgid.get(t) == cgid.get(g)]
    return n if len(n) >= 3 else [t for t in team_rows if t != g]
# typical size at a position: height and weight inside the 10th-90th percentile of all 11,340 rows at that position
def pct(xs, q): xs = sorted(xs); return xs[min(len(xs) - 1, int(q * len(xs)))]
SIZE = {p: (pct([r['PHGT'] for r in rows if r['PPOS'] == p], .1), pct([r['PHGT'] for r in rows if r['PPOS'] == p], .9), pct([r['PWGT'] for r in rows if r['PPOS'] == p], .1), pct([r['PWGT'] for r in rows if r['PPOS'] == p], .9)) for p in range(21)}
def typical(r): a, b, c, d = SIZE[r['PPOS']]; return a <= r['PHGT'] <= b and c <= r['PWGT'] <= d
donors_by_pos = collections.defaultdict(list)
for r in rows:
    if r['prov'] in ('M', 'K') and r['PGID'] not in case_pg: donors_by_pos[r['PPOS']].append(r)
team_vecs = {g: {tuple(r[k] for k in RATING) for r in L} for g, L in team_rows.items()}
donor_use = collections.Counter()
def pick_donor(ppos, target, h, w, seed, own):
    lst = [r for r in donors_by_pos[ppos] if r['TGID'] != own and tuple(r[k] for k in RATING) not in team_vecs[own]]
    for spread in range(16):
        c = [r for r in lst if abs(r['POVR'] - target) <= spread]
        if not c: continue
        c.sort(key=lambda r: (abs(r['PHGT'] - h) * 2 + abs(r['PWGT'] - w) / 4 + donor_use[r['PGID']] * 3 + abs(r['POVR'] - target) * 4, H(seed + str(r['PGID']))))
        d = c[0]; donor_use[d['PGID']] += 1; return d
    raise SystemExit(f'no donor at {ppos}')
numbers = {g: collections.Counter(r['PJEN'] for r in L) for g, L in team_rows.items()}
surnames = {g: {ln(r['PLNA']) for r in L} for g, L in team_rows.items()}
out_rows, table = [], []
EXP = ['TGID', 'PFNA', 'PLNA', 'PJEN', 'PPOS', 'PYEA', 'PRSD', 'POVR', 'PHGT', 'PWGT', 'PGHE', 'PHCL', 'RCHD']
def expect(r): return {k: r[k] for k in EXP}
def desc(r): return f"{r['PFNA']} {r['PLNA']} #{r['PJEN']} {POS[r['PPOS']]} {CLS[r['PYEA']]}{'(RS)' if r['PRSD'] else ''} {r['PHGT']}in {r['PWGT'] + 160}lb ovr {r['POVR']} face {r['PGHE']}"
for w in sorted(work, key=lambda w: (w['rep']['TGID'], w['rep']['PGID'])):
    s, rp = w['keep'], w['rep']; g = rp['TGID']; seed = f"{g}|{rp['PGID']}"
    ppos, target = rp['PPOS'], rp['POVR']
    mates = sorted([r for r in team_rows[g] if r['PGID'] not in case_pg], key=lambda r: r['PGID'])
    pos_t = [r for r in mates if r['PPOS'] == ppos and typical(r)]
    pos_n = pos_t if len(pos_t) >= 3 else sorted([r for t in neighbours(g) for r in team_rows[t] if r['PPOS'] == ppos and r['PGID'] not in case_pg and typical(r)], key=lambda r: r['PGID'])
    sz = pos_n[H(seed + 'size') % len(pos_n)]
    grp_t = [r for r in mates if GRP[r['PPOS']] == GRP[ppos] and r['PGHE'] not in (s['PGHE'], rp['PGHE'])]
    grp_f = [r for r in grp_t if r['PGHE'] != 1] or grp_t
    fc = grp_f[H(seed + 'face') % len(grp_f)]
    home = mates[H(seed + 'home') % len(mates)]
    d = pick_donor(ppos, target, sz['PHGT'], sz['PWGT'], seed, g)
    for k in range(10000):
        f1 = pool_first[H(seed + f'first{k}') % len(pool_first)]; l1 = pool_last[H(seed + f'last{k}') % len(pool_last)]
        if full(f1, l1) in taken_full or ln(l1) in surnames[g] or len(f1) > 11 or len(l1) > 13 or looks_like_someone(f1, l1): continue
        break
    else: raise SystemExit('no name')
    taken_full.add(full(f1, l1)); surnames[g].add(ln(l1)); firsts_by_last[ln(l1)].add(f1)
    jer = None
    for a0, b0 in NUMBER_RANGES[ppos]:
        free = [n for n in range(a0, b0 + 1) if numbers[g][n] == 0]
        if free: jer = free[H(seed + 'jer') % len(free)]; break
    if jer is None:
        free = [n for n in range(0, 100) if numbers[g][n] == 0]; jer = free[H(seed + 'jer') % len(free)]
    numbers[g][rp['PJEN']] -= 1; numbers[g][jer] += 1
    gset = {'PFNA': f1, 'PLNA': l1, 'PJEN': jer, 'PHGT': sz['PHGT'], 'PWGT': sz['PWGT'], 'PGHE': fc['PGHE'], 'PHCL': fc['PHCL'], 'RCHD': home['RCHD']}
    for k in DONOR: gset[k] = d[k]
    assert gset['POVR'] == d['POVR']
    gset = {k: v for k, v in gset.items() if rp[k] != v}
    note = (f"donor {d['team']} {d['PFNA']} {d['PLNA']} (PGID {d['PGID']}, {POS[d['PPOS']]} ovr {d['POVR']}); size from {sz['team']} PGID {sz['PGID']}; "
            f"face {fc['PGHE']} / hair {fc['PHCL']} from {fc['team']} PGID {fc['PGID']} ({GRP[ppos]}); hometown from team-mate PGID {home['PGID']}")
    out_rows.append(dict(case=w['case'], pgid=rp['PGID'], tgid=g, team=rp['team'], expect=expect(rp), set=gset, note=note))
    new = dict(rp); new.update(gset)
    table.append([w['case'], rp['team'], g, rp['PGID'] - g * 100, f"PGID {s['PGID']} {desc(s)}", f"PGID {rp['PGID']} {desc(rp)} [{'build add of the page player' if rp['prov'] == 'A' else 'PHOENIX26 copy'}]",
                  f"{desc(new)} (generated)", note, w['decision'], w['url']])
json.dump({'what': 'PHOENIX26-90 1.0.1: duplicate players -> generated players (gen_plan.py)', 'rows': out_rows}, open(os.path.join(OUTD, 'plan.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
with open(os.path.join(OUTD, 'changes.tsv'), 'w', encoding='utf-8', newline='') as f:
    wr = csv.writer(f, delimiter='\t', lineterminator='\n')
    wr.writerow(['case', 'team', 'tgid', 'slot', 'KEPT (unchanged)', 'REPLACED (1.0.0 row)', 'NOW (1.0.1 row)', 'how generated', 'why the two rows are one player', 'evidence'])
    wr.writerows(table)
print('overall changed:', [(r['case'], r['expect']['POVR'], r['set']['POVR']) for r in out_rows if 'POVR' in r['set']])
print(len(out_rows), 'rows,', len({r['tgid'] for r in out_rows}), 'teams; cells', sum(len(r['set']) for r in out_rows), '; donors reused', sum(1 for v in donor_use.values() if v > 1),
      '; ovr kept', all(r['set'].get('POVR', r['expect']['POVR']) == r['expect']['POVR'] for r in out_rows))
