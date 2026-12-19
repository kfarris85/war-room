"""Does adjusting a player's average for the defense predict his next game better than the plain average?

Walks each past season in order. Before every game: the player's season average, and how much the opponent allows
to his position compared with what those same offenses usually get (so a defense isn't flattered by a soft schedule),
pulled toward average while the sample is small. Prediction = average x (1 + b x (softness - 1)).
b and the shrink are fitted on the older seasons; the newest season is held out.

    python3 scripts/player_study.py <folder of player logs> data/player_study.json
"""
import sys, json, glob, os, collections
import numpy as np, pandas as pd
SRC, OUT = sys.argv[1], sys.argv[2]
# league: files, positions -> (stat, lowest average worth showing), games needed
CFG = {'nfl': ('pl_nfl*.parquet', {'QB': ('pass_yds', 150), 'RB': ('rush_yds', 30), 'WR': ('rec_yds', 30), 'TE': ('rec_yds', 20)}, 4),
       'nba': ('pl_nba*.parquet', {p: ('pts', 8) for p in 'GFC'}, 10), 'cbb': ('pl_cbb*.parquet', {p: ('pts', 8) for p in 'GFC'}, 6)}
SHRINK = [2, 4, 8, 16, 32]

def load(lg, f):
    d = pd.read_parquet(f)
    if lg == 'nfl':
        d = d[d.season_type == 'REG']; pos = d.position.replace({'FB': 'RB', 'HB': 'RB'})
        v = np.select([pos == 'QB', pos == 'RB', pos.isin(['WR', 'TE'])], [d.passing_yards, d.rushing_yards, d.receiving_yards], np.nan)
        vol = np.select([pos == 'QB', pos == 'RB', pos.isin(['WR', 'TE'])], [d.attempts, d.carries, d.targets], 0)
        o = pd.DataFrame(dict(id=d.player_id, pos=pos, team=d.team, opp=d.opponent_team, t=d.week, v=v, vol=vol))
    else:
        d = d[d.season_type.isin([2, 3])]; p = d.athlete_position_abbreviation.fillna('F').astype(str); pos = np.where(p.str.startswith('C'), 'C', np.where(p.str.endswith('G'), 'G', 'F'))
        o = pd.DataFrame(dict(id=d.athlete_id, pos=pos, team=d.team_id, opp=d.opponent_team_id, t=pd.to_datetime(d.game_date).map(lambda x: x.toordinal()), v=pd.to_numeric(d.points, errors='coerce'), vol=pd.to_numeric(d.minutes, errors='coerce')))
    o = o[o.v.notna() & (o.vol > 0)]; return o

def walk(lg, f):
    """rows: position, average, actual, sum allowed, sum expected, games, block"""
    _, want, need = CFG[lg]; d = load(lg, f); out = []
    P = collections.defaultdict(lambda: [0, 0.]); O = collections.defaultdict(lambda: [0, 0.]); D = collections.defaultdict(lambda: [0, 0., 0.])
    for t, g in d.sort_values('t').groupby('t'):
        tot = g.groupby(['team', 'opp', 'pos']).v.sum()
        for r in g.itertuples():
            if r.pos not in want: continue
            n, s = P[r.id]; dn, al, ex = D[r.opp, r.pos]
            if n >= need and s / n >= want[r.pos][1] and dn >= need: out.append((r.pos, s / n, r.v, al, ex, dn, t, r.vol))
        for (tm, op, pos), v in tot.items():       # expected = what this offense gave that position before today
            n, s = O[tm, pos]
            if n >= 2: x = D[op, pos]; x[0] += 1; x[1] += v; x[2] += s / n
        for (tm, op, pos), v in tot.items(): O[tm, pos][0] += 1; O[tm, pos][1] += v
        for r in g.itertuples(): P[r.id][0] += 1; P[r.id][1] += r.v
    return pd.DataFrame(out, columns=['pos', 'avg', 'act', 'al', 'ex', 'dn', 't', 'vol'])

def soft(x, k): m = x.ex / x.dn; return (x.al + k * m) / (x.ex + k * m)
def slope(x, s): z = x.avg * (s - 1); return float((z * (x.act - x.avg)).sum() / (z * z).sum())

if __name__ == '__main__':
    res = {}; rng = np.random.default_rng(1)
    for lg, (pat, want, _) in CFG.items():
        fs = sorted(glob.glob(os.path.join(SRC, pat))); S = [walk(lg, f) for f in fs]; tr, te = pd.concat(S[:-1]), S[-1]; yr = fs[-1][-12:-8]; res[lg] = dict(heldOut=int(yr), pos={})
        print(f'\n{lg}: trained on {len(tr)} player-games, held out {yr}: {len(te)}')
        for p in list(want) + ['ALL']:
            a, b = (tr, te) if p == 'ALL' else (tr[tr.pos == p], te[te.pos == p])
            k = min(SHRINK, key=lambda k: ((a.act - a.avg * (1 + slope(a, soft(a, k)) * (soft(a, k) - 1))) ** 2).mean()); m = slope(a, soft(a, k)); s = soft(b, k); pr = b.avg * (1 + m * (s - 1))
            e0, e1 = (b.act - b.avg).abs(), (b.act - pr).abs(); q0, q1 = (b.act - b.avg) ** 2, (b.act - pr) ** 2; dif = (e0 - e1).groupby(b.t).agg(['sum', 'size']).to_numpy(); sq = (q0 - q1).groupby(b.t).agg(['sum', 'size']).to_numpy()
            bs = [(lambda w: (dif[w, 0].sum() / dif[w, 1].sum(), sq[w, 0].sum() / sq[w, 1].sum()))(rng.integers(0, len(dif), len(dif))) for _ in range(2000)]; lo, hi = np.percentile([x[0] for x in bs], [2.5, 97.5]); slo = np.percentile([x[1] for x in bs], 2.5)
            lo3, hi3 = s.quantile(1/3), s.quantile(2/3); f = lambda w: float((b.act[w].sum() / b.avg[w].sum() - 1) * 100)
            ok = bool(lo > 0 and slo > 0)
            print(f'  {p:4s} n={len(b):6d} miss {e0.mean():6.2f} -> {e1.mean():6.2f}  ({(1-e1.mean()/e0.mean())*100:+.2f}%, 95% {lo:+.3f} to {hi:+.3f})  b={m:.2f} k={k}  vs tough {f(s<=lo3):+.1f}%  vs soft {f(s>=hi3):+.1f}%  {"PASS" if ok else "no clear gain"}')
            res[lg]['pos'][p] = dict(n=len(b), missPlain=round(e0.mean(), 2), missAdj=round(e1.mean(), 2), b=round(m, 3), k=k, tough=round(f(s <= lo3), 1), soft=round(f(s >= hi3), 1), passed=ok)
    json.dump(res, open(OUT, 'w'), indent=1)
