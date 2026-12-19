"""Which unit stats actually predict the final margin? (run by hand, about once a season)

For every past game, rate both teams from games played BEFORE it, opponent-adjusted (engine.adjust), take the
difference in each unit, and fit a ridge regression on the final margin. Older seasons train; the newest full
season is held out. Coefficients become "points per unit of edge" on the matchup page.

    python3 scripts/study.py <folder of parquet files> data/study.json
"""
import sys, json, glob, os
import numpy as np
from sklearn.linear_model import RidgeCV
from engine import *

SRC, OUT = sys.argv[1], sys.argv[2]
CFG = {'nfl': ('pbp*.parquet', 2019, 2025, 4, 1), 'nba': ('nbatb*.parquet', 2022, 2026, 15, 4), 'cbb': ('cbbtb*.parquet', 2022, 2026, 8, 4)}

def run(lg):
    pat, lo, hi, ming, step = CFG[lg]; files = [f for f in sorted(glob.glob(os.path.join(SRC, pat))) if lo <= int(f[-12:-8]) <= hi]
    data = [LOAD[lg](f) for f in files]; lams = [shrinkage(r, SPEC[lg]) for r, _ in data]; lam = {k: float(np.median([l[k] for l in lams])) for k in lams[0]}
    X, y, S = [], [], []; names = None
    for r, m in data:
        r = r.merge(m[['game_id', 'order']], on='game_id'); days = sorted(m.order.unique())
        for a in range(0, len(days), step):
            block = days[a:a + step]; past = r[r.order < block[0]]
            if not len(past): continue
            n = past.groupby('team').size(); todo = [g for g in m[m.order.isin(block)].itertuples() if min(n.get(g.home, 0), n.get(g.away, 0)) >= ming]
            if not todo: continue
            v = vectors(past, lg, lam); names = names or list(next(iter(v.values())))
            for g in todo: X.append([v[g.home].get(k, 0) - v[g.away].get(k, 0) for k in names]); y.append(g.hs - g.as_); S.append(int(g.season))
    X, y, S = np.array(X), np.array(y, float), np.array(S); hold = max(S); tr, te = S != hold, S == hold; al = np.logspace(-1, 5, 40)
    sd = X[tr].std(0); p = RidgeCV(alphas=al).fit(X[tr] / sd, y[tr]).predict(X[te] / sd); dec = y[te] != 0
    sd = X.std(0); f = RidgeCV(alphas=al).fit(X / sd, y); c = f.coef_
    acc, home = float(((p > 0) == (y[te] > 0))[dec].mean()), float((y[te] > 0)[dec].mean())
    print(f'\n{lg}: {len(y)} games; held-out {hold} n={te.sum()}  winners {acc:.1%} (home team {home:.1%})  corr {np.corrcoef(p, y[te])[0,1]:.3f}  home edge {f.intercept_:.2f}')
    for i in np.argsort(-np.abs(c)): print(f'   {names[i]:10s} {c[i]:+.2f} pts per typical edge')
    return dict(games=len(y), seasons=[int(min(S)), int(hold)], heldOut=int(hold), heldOutGames=int(te.sum()), winners=round(acc, 3), homeTeam=round(home, 3), homeEdge=round(float(f.intercept_), 2),
                typical={k: round(float(v), 2) for k, v in zip(names, c)}, perUnit={k: float(a / b) for k, a, b in zip(names, c, sd)}, shrink={f'{a}.{b}': round(v, 2) for (a, b), v in lam.items()})

if __name__ == '__main__': json.dump({lg: run(lg) for lg in CFG}, open(OUT, 'w'), indent=1)
