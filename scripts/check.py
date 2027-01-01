"""Cross-checks the built files against independent numbers. Exit 1 stops a bad build from going live.

    python3 scripts/check.py <dashboard repo checkout> <data folder>
"""
import sys, os, json
D, O = sys.argv[1:3]; J = lambda p: json.load(open(p)); dash = lambda f: J(os.path.join(D, 'data', f)); bad = []
LG = {l: J(os.path.join(O, l + '.json')) for l in ('nfl', 'cfb', 'nba', 'cbb', 'nhl', 'mlb', 'epl', 'mls')}
def ok(c, msg): print(('ok   ' if c else 'FAIL ') + msg); c or bad.append(msg)
for l, (lo, hi) in dict(nfl=(32, 32), cfb=(125, 145), nba=(30, 30), cbb=(350, 375), nhl=(32, 32), mlb=(30, 30), epl=(20, 20), mls=(28, 32)).items():
    T = LG[l]['teams']; U = [u['key'] for u in LG[l]['units']]; ok(lo <= len(T) <= hi, f'{l}: {len(T)} teams')
    miss = [t['abbr'] for t in T.values() if any(not isinstance(t['u'].get(u), list) for u in U)]; ok(len(miss) <= .03 * len(T), f'{l}: every team rated in every area ({len(miss)} missing)')
def cmp(name, pairs, tol=0, share=.9):
    hit = sum(abs(a - b) <= tol for a, b in pairs); ok(pairs and hit >= share * len(pairs), f'{name}: {hit} of {len(pairs)} agree')
w = lambda s: tuple(map(int, s.split('-')[:2]))
g = lambda s: sum(w(s))
R = dash('nba_ranks.json')['teams']; cmp('NBA games played vs your model', [(g(t['form']['rec']['all']), R[t['abbr']]['w'] + R[t['abbr']]['l']) for t in LG['nba']['teams'].values() if t['abbr'] in R], 1)
cmp('NBA wins vs your model', [(w(t['form']['rec']['all'])[0], R[t['abbr']]['w']) for t in LG['nba']['teams'].values() if t['abbr'] in R], 1)
R = dash('cbbd.json')['teams']; cmp('College basketball wins vs CollegeBasketballData', [(w(t['form']['rec']['all'])[0], w(R[i]['record'])[0]) for i, t in LG['cbb']['teams'].items() if R.get(i, {}).get('record')], 1)
R = dash('cfb_ranks.json')['teams']; cmp('College football records vs your model', [(w(t['form']['rec']['all'])[0], w(R[i]['rec'])[0]) for i, t in LG['cfb']['teams'].items() if i in R], 1)
for l, k, tol in (('nfl', 'PTS/G', 1.5), ('nba', 'PPG', 1.5), ('cbb', 'PPG', 2.5), ('nhl', 'GPG', .15)):
    by = {t['abbr']: t for t in LG[l]['teams'].values()}; m = 'gpg' if l == 'nhl' else 'ppg'; P = []
    for x in dash('fox_stats.json')['games']:
        if x['lg'] == l:
            for s in x['stats']:
                if s[0] == k: P += [(by[a]['m'][m][0], float(v)) for a, v in zip(x['teams'], s[1:]) if a in by]
    if len(P) >= 6: cmp(f'{l.upper()} scoring vs Fox Sports', P, tol, .85)
D2 = dash('mlb_dsplits.json')['teams']; cmp('MLB runs per game vs ESPN season splits', [(t['m']['rpg'][0], D2[i]['off_runs']['v']) for i, t in LG['mlb']['teams'].items() if i in D2], .15)
cmp('MLB runs allowed per game vs ESPN season splits', [(t['m']['ra'][0], D2[i]['runs_allowed']['v']) for i, t in LG['mlb']['teams'].items() if i in D2], .25)
cmp('MLB games played: 162 each', [(sum(map(int, t['form']['rec']['all'].split('-'))), 162) for t in LG['mlb']['teams'].values()], 2) if LG['mlb']['through'][5:] > '09-25' else None   # once the regular season is over
import numpy as np
for l, k in (('nfl', 'QB.pass_yds'), ('nfl', 'WR.rec_yds'), ('nba', 'G.pts'), ('cbb', 'G.pts')):   # the schedule fix should nudge the raw ranks, not scramble them
    p, q = k.split('.'); R = dash(l + '_dvp.json')['teams']; P = [(t['vsp'][k], R[i][p][q]['rank']) for i, t in LG[l]['teams'].items() if k in (t.get('vsp') or {}) and i in R]
    c = float(np.corrcoef(np.array(P).T)[0, 1]) if len(P) > 5 else 0; ok(c > .5, f'{l} {k} toughness vs raw allowed ranks: correlation {c:.2f}')
ok(all(t['rk'][1] < u['rk'][1] or t['rk'][0] <= u['rk'][0] for l in LG for t in LG[l]['teams'].values() for u in LG[l]['teams'].values() if t.get('rk') and u.get('rk') and l != 'cbb'), 'stats rank and edges agree')
ok(all(sum(bool(t.get('reg')) for t in LG[l]['teams'].values()) > .8 * len(LG[l]['teams']) for l in ('nfl', 'nba', 'nhl')), 'NFL, NBA and NHL teams have regulars for the Hurt line')
for l in ('nfl', 'nba', 'cbb', 'cfb', 'nhl'): ok(sum(bool((t.get('form') or {}).get('rec')) for t in LG[l]['teams'].values()) > .95 * len(LG[l]['teams']), f'{l}: teams have a record and recent form')   # Jan 1 2027: NHL lost both for days without an error
C = J(os.path.join(O, 'cards.json'))['lg']   # the dashboard reads this one
ok(all(C[l]['t'][i][3] == [t['u'][u['key']][0] if isinstance(t['u'].get(u['key']), list) else None for u in LG[l]['units']] for l in LG for i, t in LG[l]['teams'].items()), 'cards.json matches the league files')
sys.exit(f'{len(bad)} checks failed' if bad else 0)
