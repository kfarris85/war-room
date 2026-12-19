"""Shared math: turn play-by-play / box scores into opponent-adjusted unit ratings measured in points.

1. games()      one row per team-game with the counts behind each stat
2. adjust()     weighted ridge: rate = league + my offense + your defense. Strips out schedule and shrinks small samples.
3. study.py     fits how many points each adjusted edge is worth on past seasons -> data/study.json
4. build.py     applies those points to this season
"""
import numpy as np, pandas as pd

# stat: (numerator, denominator, +1 if more is good for the offense)
NFL = {'pass': ('passE', 'passN', 1), 'rush': ('rushE', 'rushN', 1), 'sr': ('sr', 'n', 1), 'expl': ('ex', 'n', 1),
       'd3': ('c3', 't3', 1), 'rz': ('rztd', 'rz', 1), 'sack': ('sk', 'db', -1), 'to': ('to', 'dr', -1)}
HOOP = {'efg': ('efgN', 'fga', 1), 'tov': ('to', 'poss', -1), 'orb': ('orb', 'orch', 1), 'ftr': ('ftm', 'fga', 1)}
SPEC = {'nfl': NFL, 'nba': HOOP, 'cbb': HOOP}

NFL_COLS = ['game_id','season','week','season_type','home_team','away_team','posteam','defteam','play_type','epa','success','yards_gained','pass','rush',
            'qb_dropback','sack','interception','fumble_lost','third_down_converted','third_down_failed','drive_inside20','fixed_drive','fixed_drive_result',
            'special_teams_play','home_score','away_score','field_goal_result']

def nfl_games(path):
    p = pd.read_parquet(path, columns=NFL_COLS); p = p[p.season_type == 'REG']
    st = p[(p.special_teams_play == 1) & p.epa.notna() & p.posteam.notna() & p.defteam.notna()]
    s = p[((p['pass'] == 1) | (p['rush'] == 1)) & p.epa.notna() & p.posteam.notna()].copy()
    s['ex'] = np.where(s['pass'] == 1, s.yards_gained >= 20, s.yards_gained >= 12).astype(float)
    s['to'] = s.interception.fillna(0) + s.fumble_lost.fillna(0)
    r = s.groupby(['game_id','posteam','defteam']).agg(n=('epa','size'), sr=('success','sum'), ex=('ex','sum'), to=('to','sum'), sk=('sack','sum'),
            db=('qb_dropback','sum'), c3=('third_down_converted','sum'), f3=('third_down_failed','sum'), yds=('yards_gained','sum')).reset_index()
    for k, f in (('pass', s['pass'] == 1), ('rush', s['rush'] == 1)):
        x = s[f].groupby(['game_id','posteam']).agg(E=('epa','sum'), N=('epa','size'), Y=('yards_gained','sum')).reset_index()
        x.columns = ['game_id','posteam',k+'E',k+'N',k+'Y']; r = r.merge(x, how='left')
    d = p[p.posteam.notna()].groupby(['game_id','posteam','fixed_drive']).agg(rz=('drive_inside20','max'), res=('fixed_drive_result','last')).reset_index()
    d['rztd'] = ((d.rz == 1) & (d.res == 'Touchdown')).astype(float); d['rz'] = (d.rz == 1).astype(float)
    r = r.merge(d.groupby(['game_id','posteam']).agg(rz=('rz','sum'), rztd=('rztd','sum'), dr=('rz','size')).reset_index(), how='left')
    r['t3'] = r.c3 + r.f3
    # special teams EPA: every kick counts for one side and against the other
    grp = st.play_type.map({'field_goal':'kick','extra_point':'kick','punt':'punt','kickoff':'ko'})
    for k in ('ste','kick','punt','ko'):
        x = st if k == 'ste' else st[grp == k]
        a = x.groupby(['game_id','posteam']).epa.sum().rename(k+'A').reset_index(); b = x.groupby(['game_id','defteam']).epa.sum().rename(k+'B').reset_index().rename(columns={'defteam':'posteam'})
        r = r.merge(a, how='left').merge(b, how='left'); r[k] = r[k+'A'].fillna(0) - r[k+'B'].fillna(0)
    fg = p[p.field_goal_result.notna()].assign(m=lambda x: (x.field_goal_result == 'made').astype(float)).groupby(['game_id','posteam']).agg(fgm=('m','sum'), fga_=('m','size')).reset_index()
    r = r.merge(fg, how='left')
    m = p.groupby('game_id').agg(season=('season','first'), order=('week','first'), home=('home_team','first'), away=('away_team','first'), hs=('home_score','max'), as_=('away_score','max')).reset_index()
    num = r.select_dtypes('number').columns; r[num] = r[num].fillna(0)
    return r.rename(columns={'posteam':'team','defteam':'opp'}), m

def hoop_games(path):
    b = pd.read_parquet(path); b = b[b.season_type.isin([2, 3]) & b.team_score.notna()].copy()
    for c in ['field_goals_made','field_goals_attempted','three_point_field_goals_made','three_point_field_goals_attempted','free_throws_attempted','free_throws_made','offensive_rebounds','defensive_rebounds','turnovers','total_turnovers','team_score','opponent_team_score','assists','blocks','steals','points_in_paint','fast_break_points']:
        b[c] = pd.to_numeric(b[c], errors='coerce') if c in b else np.nan
    b['turnovers'] = b.total_turnovers.fillna(b.turnovers); b = b[b.field_goals_attempted > 0]
    b['team_id'] = b.team_id.astype(str); b['opponent_team_id'] = b.opponent_team_id.astype(str)
    b['efgN'] = b.field_goals_made + .5 * b.three_point_field_goals_made; b['fga'] = b.field_goals_attempted
    b['poss'] = b.fga + .44 * b.free_throws_attempted - b.offensive_rebounds + b.turnovers
    o = b[['game_id','team_id','defensive_rebounds']].rename(columns={'team_id':'opponent_team_id','defensive_rebounds':'odr'}); b = b.merge(o, on=['game_id','opponent_team_id'])
    b['orch'] = b.offensive_rebounds + b.odr
    r = b.rename(columns={'team_id':'team','opponent_team_id':'opp','offensive_rebounds':'orb','free_throws_made':'ftm','turnovers':'to','team_score':'pts','opponent_team_score':'opts',
                          'three_point_field_goals_made':'tpm','three_point_field_goals_attempted':'tpa'})
    h = b[b.team_home_away == 'home']
    m = h.rename(columns={'team_id':'home','opponent_team_id':'away','team_score':'hs','opponent_team_score':'as_'})[['game_id','season','game_date','home','away','hs','as_']].copy()
    m['order'] = pd.to_datetime(m.game_date).map(lambda d: d.toordinal())
    return r, m

LOAD = {'nfl': nfl_games, 'nba': hoop_games, 'cbb': hoop_games}

def shrinkage(r, spec):
    """How many average games of evidence a stat needs before it beats assuming a team is average (noise / true spread)."""
    out = {}
    for k, (a, b, _) in spec.items():
        for side, key in (('off', 'team'), ('def', 'opp')):
            x = r[r[b] > 0]; y = x[a] / x[b]; g = y.groupby(x[key]); n = g.size(); ok = n >= 5
            noise = (g.var()[ok] * (n[ok] - 1)).sum() / (n[ok] - 1).sum(); spread = max(g.mean()[ok].var() - noise / n[ok].mean(), noise / 60)
            out[k, side] = float(noise / spread)
    return out

def adjust(r, spec, lam):
    """{stat: (league rate, {team: offense effect}, {team: allowed effect})}"""
    teams = sorted(set(r.team) | set(r.opp)); ix = {t: i for i, t in enumerate(teams)}; T = len(teams)
    i, j = r.team.map(ix).to_numpy(), r.opp.map(ix).to_numpy() + T; out = {}
    for k, (a, b, _) in spec.items():
        d = r[b].to_numpy(float); ok = d > 0; y = r[a].to_numpy(float)[ok] / d[ok]; w = d[ok] / d[ok].mean(); I, J = i[ok], j[ok]; mu = (w * y).sum() / w.sum()
        A = np.zeros((2*T, 2*T)); np.add.at(A, (I, I), w); np.add.at(A, (J, J), w); np.add.at(A, (I, J), w); np.add.at(A, (J, I), w)
        A[np.arange(T), np.arange(T)] += lam[k, 'off']; A[np.arange(T, 2*T), np.arange(T, 2*T)] += lam[k, 'def']
        z = np.zeros(2*T); np.add.at(z, I, w * (y - mu)); np.add.at(z, J, w * (y - mu)); s = np.linalg.solve(A, z)
        out[k] = (float(mu), dict(zip(teams, s[:T])), dict(zip(teams, s[T:])))
    return out

def st_rating(r, lam=8.):
    g = r.groupby('team').ste; return (g.sum() / (g.size() + lam)).to_dict()

def vectors(r, lg, lam):
    """{team: {'pass.off': good-is-positive effect, 'pass.def': ..., 'st': ...}}"""
    spec = SPEC[lg]; adj = adjust(r, spec, lam); v = {}
    for k, (_, _, s) in spec.items():
        _, o, d = adj[k]
        for t in o: v.setdefault(t, {})[k + '.off'] = s * o[t]; v[t][k + '.def'] = -s * d[t]
    if lg == 'nfl':
        for t, x in st_rating(r).items(): v[t]['st'] = x
    return v
