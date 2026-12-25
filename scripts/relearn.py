"""Self-learning weights (Dec 24 2026, the owner). Workflow "Relearn weights", monthly.

    python3 scripts/relearn.py <parquet cache folder> data/study.json

War Room turns each stat edge into points with weights fitted on past seasons (study.py). This job re-tests them on the
season being played. For each league it fits new weights on past seasons plus the first 70% of this season's games, then
both sets predict the newest 30%, which neither has seen. The new weights go live only if they miss by less, with a
t score of 2 or better over MIN_TEST+ games. Otherwise nothing changes. Every check is logged in study.json "learn".
"""
import sys, os, json, urllib.request, datetime as dt
import numpy as np
from sklearn.linear_model import RidgeCV
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import engine as E

PQ, OUT = sys.argv[1:3]; os.makedirs(PQ, exist_ok=True)
TODAY = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=6)).date(); FALL = TODAY.year if TODAY.month >= 7 else TODAY.year - 1
SDV = 'https://raw.githubusercontent.com/sportsdataverse/{}/team_box/parquet/team_box_{}.parquet'
# league: (file name, address, first season, season being played, games a team needs first, days per step)
CFG = {'nfl': ('pbp', lambda y: f'https://github.com/nflverse/nflverse-data/releases/download/pbp/play_by_play_{y}.parquet', 2019, FALL, 4, 1),
       'nba': ('nbatb', lambda y: SDV.format('hoopr-nba-data/main/nba', y), 2022, FALL + 1, 15, 4),
       'cbb': ('cbbtb', lambda y: SDV.format('hoopR-mbb-data/main/mbb', y), 2022, FALL + 1, 8, 4)}
MIN_TEST, MIN_T = {'nfl': 60, 'nba': 100, 'cbb': 300}, 2.0


def fetch(name, url):
    p = os.path.join(PQ, name)
    if not os.path.exists(p):
        with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'war-room'}), timeout=300) as r, open(p + '.t', 'wb') as f: f.write(r.read())
        os.replace(p + '.t', p)
    return p


def rows(lg, path, lam, ming, step, names):
    """One row per game: stat edges from games played before it, the final margin and the day."""
    r, m = E.LOAD[lg](path); r = r.merge(m[['game_id', 'order']], on='game_id'); days = sorted(m.order.unique()); X, y, o = [], [], []
    for a in range(0, len(days), step):
        block = days[a:a + step]; past = r[r.order < block[0]]
        if not len(past): continue
        n = past.groupby('team').size(); todo = [g for g in m[m.order.isin(block)].itertuples() if min(n.get(g.home, 0), n.get(g.away, 0)) >= ming]
        if not todo: continue
        v = E.vectors(past, lg, lam)
        for g in todo: X.append([v[g.home].get(k, 0) - v[g.away].get(k, 0) for k in names]); y.append(g.hs - g.as_); o.append(g.order)
    return np.array(X, float).reshape(-1, len(names)), np.array(y, float), np.array(o)


def fit(X, y):
    sd = X.std(0); f = RidgeCV(alphas=np.logspace(-1, 5, 40)).fit(X / sd, y); return f.coef_ / sd, float(f.intercept_), f.coef_


def check(lg, S):
    pre, url, lo, now, ming, step = CFG[lg]; names = list(S['perUnit']); lam = {tuple(k.split('.')): v for k, v in S['shrink'].items()}
    cx, cy, co = rows(lg, fetch(f'{pre}{now}.parquet', url(now)), lam, ming, step, names)
    e = dict(date=str(TODAY), season=now, games=len(cy)); need = MIN_TEST[lg]
    if .3 * len(cy) < need: return dict(e, result='waiting', why=f'needs {int(np.ceil(need / .3))} games this season, has {len(cy)}'), None
    old = [rows(lg, fetch(f'{pre}{s}.parquet', url(s)), lam, ming, step, names) for s in range(lo, now)]
    px, py = np.concatenate([o[0] for o in old]), np.concatenate([o[1] for o in old])
    cut = np.sort(co)[int(.7 * len(co))]; a, b = co < cut, co >= cut       # split between days, never inside one
    w, h, _ = fit(np.r_[px, cx[a]], np.r_[py, cy[a]]); lw = np.array([S['perUnit'][k] for k in names])
    pn, pl = cx[b] @ w + h, cx[b] @ lw + S['homeEdge']; d = abs(pl - cy[b]) - abs(pn - cy[b]); t = float(d.mean() / (d.std(ddof=1) / len(d) ** .5))
    win = lambda p: round(100 * float(((p > 0) == (cy[b] > 0))[cy[b] != 0].mean()), 1)
    e.update(tested=int(b.sum()), miss_live=round(float(abs(pl - cy[b]).mean()), 3), miss_new=round(float(abs(pn - cy[b]).mean()), 3), winners_live=win(pl), winners_new=win(pn), t=round(t, 2))
    if t < MIN_T: return dict(e, result='kept', why='the new weights did not clearly beat the current ones'), None
    w, h, c = fit(np.r_[px, cx], np.r_[py, cy])
    return dict(e, result='updated', why='the new weights beat the current ones on games neither had seen'), dict(
        S, perUnit={k: float(x) for k, x in zip(names, w)}, typical={k: round(float(x), 2) for k, x in zip(names, c)}, homeEdge=round(h, 2), relearned=str(TODAY))


if __name__ == '__main__':
    J = json.load(open(OUT)); log = J.setdefault('learn', []); bad = []
    for lg in CFG:
        try: e, new = check(lg, J[lg])
        except Exception as x: bad.append(lg); print(lg, 'failed:', repr(x)); continue
        print(lg, e); log.append(dict(lg=lg, **e))
        if new: J[lg] = new
    J['learn'] = log[-60:]; json.dump(J, open(OUT, 'w'), indent=1)
    if bad: sys.exit('failed: ' + ', '.join(bad))
