"""Builds data/<league>.json for War Room: every team's unit ratings, stats, players, coach, form and injuries.

    python3 scripts/build.py <dashboard repo checkout> <parquet cache folder> <output folder> [league ...]

Stats come from the Game Center repo (kfarris85/dashboard/data), nflverse and hoopR, so nothing is maintained twice.
ESPN supplies coaches, team colors and NHL results; when ESPN can't be reached those parts keep their last values.
Each league is independent: one failing keeps its old file and the run carries on.
"""
import sys, os, json, math, csv, time, datetime as dt, urllib.request, collections, traceback
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import engine as E

jl_ = lambda p: json.load(open(p)) if os.path.exists(p) else {}
DASH, PQ, OUT = (os.path.abspath(x) for x in sys.argv[1:4]); ONLY = sys.argv[4:]
HERE = os.path.dirname(os.path.abspath(__file__)); STUDY = json.load(open(os.path.join(HERE, '..', 'data', 'study.json'))); PSTUDY = jl_(os.path.join(HERE, '..', 'data', 'player_study.json'))
NOW = dt.datetime.now(dt.timezone.utc); CT = NOW - dt.timedelta(hours=6); TODAY = CT.date()
FALL = TODAY.year if TODAY.month >= 7 else TODAY.year - 1          # season that started last fall
PATH = {'nfl': 'football/nfl', 'cfb': 'football/college-football', 'nba': 'basketball/nba', 'cbb': 'basketball/mens-college-basketball',
        'nhl': 'hockey/nhl', 'mlb': 'baseball/mlb', 'epl': 'soccer/eng.1', 'mls': 'soccer/usa.1'}
CORE = {k: v.replace('/', '/leagues/') for k, v in PATH.items()}
CSEASON = {'nfl': FALL, 'cfb': FALL, 'nba': FALL + 1, 'cbb': FALL + 1, 'nhl': FALL + 1, 'mlb': TODAY.year if TODAY.month >= 3 else TODAY.year - 1, 'epl': FALL, 'mls': TODAY.year}
log = lambda *a: print(*a, flush=True)
jl = lambda p, d=None: json.load(open(p)) if os.path.exists(p) else d
dash = lambda f, d=None: jl(os.path.join(DASH, 'data', f), {} if d is None else d)
num = lambda v: None if v is None or (isinstance(v, float) and (math.isnan(v) or math.isinf(v))) else float(v)
rd = lambda v, n=1: None if num(v) is None else round(float(v), n)

fx = lambda v, n=1: None if num(v) is None else f'{float(v):.{n}f}'          # stat text with a fixed number of decimals

def clean(o):
    """NaN is not valid JSON and browsers reject the whole file, so missing numbers become null."""
    if isinstance(o, dict): return {k: clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)): return [clean(v) for v in o]
    if isinstance(o, np.generic): o = o.item()
    return None if isinstance(o, float) and not math.isfinite(o) else o

ESPN_OK = None
def espn(url, tries=2):
    """None when ESPN can't be reached (one failed first call switches ESPN off for the run)."""
    global ESPN_OK
    if ESPN_OK is False: return None
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url.replace('http://', 'https://'), headers={'User-Agent': 'Mozilla/5.0 (war-room)'}), timeout=25) as r: d = json.loads(r.read()); ESPN_OK = True; return d
        except urllib.error.HTTPError as e:
            if e.code == 404: ESPN_OK = True; return None
            time.sleep(1 + 2 * i)
        except Exception: time.sleep(1 + 2 * i)
    if ESPN_OK is None: ESPN_OK = False; log('ESPN unreachable: keeping previous coaches, colors and NHL results')
    return None

def download(url, name):
    p = os.path.join(PQ, name)
    if os.environ.get('CI') or not os.path.exists(p):
        for k in range(4):                                     # Jan 1 2027: GitHub sometimes answers 429 or 503 for a moment, which dropped college football and basketball from a build
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'war-room'}), timeout=180) as r, open(p + '.t', 'wb') as f: f.write(r.read())
                break
            except Exception as e:
                if k == 3 or getattr(e, 'code', 0) in (401, 403, 404): raise
                log(f'{name}: {e}, trying again'); time.sleep(10 * 2 ** k)
        os.replace(p + '.t', p)
    return p

# ------------------------------------------------------------------ metric definitions
# key: (label, unit, side, higher is better, decimals, suffix, what it means). side: off / def / both
def M(label, unit, side, hi, dec, suf, tip, eng=None, lvl=None): return dict(label=label, unit=unit, side=side, hi=hi, dec=dec, suf=suf, tip=tip, eng=eng, lvl=lvl)
NFLM = {
 'pass': M('Pass efficiency', 'off', 'off', 1, 3, '', 'Expected points added per pass play, sacks included', 'pass.off'),
 'sr': M('Success rate', 'off', 'off', 1, 1, '%', 'Share of plays that keep the offense on schedule', 'sr.off'),
 'rush': M('Run efficiency', 'off', 'off', 1, 3, '', 'Expected points added per run', 'rush.off'),
 'd3': M('Third down', 'off', 'off', 1, 1, '%', 'Third downs converted', 'd3.off'),
 'expl': M('Big plays', 'off', 'off', 1, 1, '%', 'Passes of 20+ or runs of 12+ yards, per play', 'expl.off'),
 'rz': M('Red zone TDs', 'off', 'off', 1, 1, '%', 'Trips inside the 20 that end in a touchdown', 'rz.off'),
 'passD': M('Pass defense', 'def', 'def', 0, 3, '', 'Expected points allowed per pass play', 'pass.def'),
 'rushD': M('Run defense', 'def', 'def', 0, 3, '', 'Expected points allowed per run', 'rush.def'),
 'explD': M('Big plays allowed', 'def', 'def', 0, 1, '%', 'Explosive plays given up, per play', 'expl.def'),
 'srD': M('Success rate allowed', 'def', 'def', 0, 1, '%', 'Share of plays the offense stays on schedule', 'sr.def'),
 'rzD': M('Red zone TDs allowed', 'def', 'def', 0, 1, '%', 'Opponent trips inside the 20 that end in a touchdown', 'rz.def'),
 'd3D': M('Third down allowed', 'def', 'def', 0, 1, '%', 'Third downs converted against them', 'd3.def'),
 'st': M('Kicking game, overall', 'st', 'both', 1, 2, '', 'Expected points added per game on every kick and return', 'st'),
 'fg': M('Field goals made', 'st', 'both', 1, 1, '%', 'Field goals made out of attempted', lvl=1),
 'punt': M('Punts and punt returns', 'st', 'both', 1, 2, '', 'Expected points added per game', lvl=1),
 'ko': M('Kickoffs and returns', 'st', 'both', 1, 2, '', 'Expected points added per game', lvl=1),
 'take': M('Takeaways per game', 'to', 'def', 1, 2, '', 'Interceptions plus fumbles recovered', 'to.def'),
 'give': M('Giveaways per game', 'to', 'off', 0, 2, '', 'Interceptions plus fumbles lost', 'to.off'),
 'prot': M('Sack rate allowed', 'line', 'off', 0, 1, '%', 'Dropbacks that end in a sack', 'sack.off'),
 'rushr': M('Sack rate', 'line', 'def', 1, 1, '%', 'Opponent dropbacks that end in a sack', 'sack.def'),
 'ppg': M('Points per game', 'basic', 'off', 1, 1, '', 'Season average', lvl=0), 'opp': M('Points allowed', 'basic', 'def', 0, 1, '', 'Season average', lvl=0),
 'ypg': M('Yards per game', 'basic', 'off', 1, 0, '', 'Season average', lvl=0), 'oypg': M('Yards allowed', 'basic', 'def', 0, 0, '', 'Season average', lvl=0)}
HOOPM = {
 'efg': M('Shooting (eFG%)', 'off', 'off', 1, 1, '%', 'Field goal % with threes worth half again as much', 'efg.off'),
 'tp': M('Three-point %', 'off', 'off', 1, 1, '%', 'Threes made out of attempted', lvl=1),
 'tpr': M('Threes attempted', 'off', 'off', 1, 1, '%', 'Share of shots taken from three', lvl=0),
 'efgD': M('Shooting allowed (eFG%)', 'def', 'def', 0, 1, '%', 'Opponent field goal % with threes weighted', 'efg.def'),
 'tpD': M('Three-point % allowed', 'def', 'def', 0, 1, '%', 'Opponent threes made out of attempted', lvl=1),
 'blk': M('Blocks per game', 'def', 'def', 1, 1, '', 'Season average', lvl=1),
 'orb': M('Offensive rebounding', 'reb', 'off', 1, 1, '%', 'Own misses rebounded', 'orb.off'),
 'orbD': M('Offensive boards allowed', 'reb', 'def', 0, 1, '%', 'Opponent misses the opponent gets back', 'orb.def'),
 'tov': M('Turnover rate', 'to', 'off', 0, 1, '%', 'Possessions lost to a turnover', 'tov.off'),
 'tovD': M('Turnovers forced', 'to', 'def', 1, 1, '%', 'Opponent possessions that end in a turnover', 'tov.def'),
 'ftr': M('Free throws earned', 'ft', 'off', 1, 1, '', 'Free throws made per 100 shots', 'ftr.off'),
 'ftrD': M('Free throws given up', 'ft', 'def', 0, 1, '', 'Opponent free throws made per 100 shots', 'ftr.def'),
 'ppg': M('Points per game', 'basic', 'off', 1, 1, '', 'Season average', lvl=0), 'opp': M('Points allowed', 'basic', 'def', 0, 1, '', 'Season average', lvl=0),
 'ortg': M('Points per 100 trips', 'basic', 'off', 1, 1, '', 'Offensive rating', lvl=0), 'drtg': M('Allowed per 100 trips', 'basic', 'def', 0, 1, '', 'Defensive rating', lvl=0),
 'pace': M('Pace', 'basic', 'both', 1, 1, '', 'Possessions per game. Higher is faster, not better', lvl=0)}
CFBM = {
 'sr': M('Success rate', 'off', 'off', 1, 1, '%', 'Share of plays that stay on schedule', lvl=3), 'expl': M('Explosiveness', 'off', 'off', 1, 2, '', 'Average value of successful plays', lvl=3),
 'pass': M('Pass efficiency', 'off', 'off', 1, 3, '', 'Predicted points added per pass', lvl=3), 'rush': M('Run efficiency', 'off', 'off', 1, 3, '', 'Predicted points added per run', lvl=2),
 'ppo': M('Finishing drives', 'off', 'off', 1, 2, '', 'Points per trip inside the 40', lvl=2), 'hav': M('Havoc allowed', 'off', 'off', 0, 1, '%', 'Plays lost to sacks, tackles for loss and turnovers', lvl=2),
 'srD': M('Success rate allowed', 'def', 'def', 0, 1, '%', 'Share of plays the offense stays on schedule', lvl=3), 'explD': M('Explosiveness allowed', 'def', 'def', 0, 2, '', 'Average value of successful plays given up', lvl=3),
 'passD': M('Pass defense', 'def', 'def', 0, 3, '', 'Predicted points allowed per pass', lvl=3), 'rushD': M('Run defense', 'def', 'def', 0, 3, '', 'Predicted points allowed per run', lvl=2),
 'ppoD': M('Stops inside the 40', 'def', 'def', 0, 2, '', 'Points allowed per trip inside the 40', lvl=2), 'havD': M('Havoc created', 'def', 'def', 1, 1, '%', 'Sacks, tackles for loss, turnovers and break-ups per play', lvl=2),
 'st': M('Special teams rating', 'st', 'both', 1, 1, '', 'SP+ special teams, points per game vs average', lvl=2),
 'fp': M('Starting field position', 'st', 'off', 0, 1, '', 'Average yards to the end zone when drives start', lvl=2), 'fpD': M('Opponent field position', 'st', 'def', 1, 1, '', 'Average yards the opponent has to go', lvl=2),
 'ppg': M('Points per game', 'basic', 'off', 1, 1, '', 'Season average', lvl=0), 'opp': M('Points allowed', 'basic', 'def', 0, 1, '', 'Season average', lvl=0)}
NHLM = {
 'xgf': M('Chances created', 'off', 'off', 1, 2, '', 'Expected goals per 60 minutes at 5-on-5', lvl=3), 'hdf': M('High-danger shots', 'off', 'off', 1, 1, '', 'Per 60 minutes at 5-on-5', lvl=2),
 'fin': M('Finishing', 'off', 'off', 1, 2, '', 'Goals per game above expected. Swings a lot', lvl=1), 'cf': M('Shot share', 'off', 'both', 1, 1, '%', 'Share of all 5-on-5 shot attempts', lvl=2),
 'xga': M('Chances allowed', 'def', 'def', 0, 2, '', 'Expected goals against per 60 at 5-on-5', lvl=3), 'hda': M('High-danger shots allowed', 'def', 'def', 0, 1, '', 'Per 60 minutes at 5-on-5', lvl=2),
 'pp': M('Power play', 'pp', 'off', 1, 2, '', 'Expected goals per 60 minutes of power play', lvl=2), 'pk': M('Penalty kill', 'pk', 'def', 0, 2, '', 'Expected goals against per 60 minutes short-handed', lvl=2),
 'gsax': M('Goals saved above expected', 'g', 'def', 1, 2, '', 'Per game, against the quality of shots faced', lvl=2),
 'gpg': M('Goals per game', 'basic', 'off', 1, 2, '', 'Season average', lvl=0), 'gag': M('Goals allowed', 'basic', 'def', 0, 2, '', 'Season average', lvl=0)}
SOCM = {
 'att': M('Attack rating', 'off', 'off', 1, 2, '', 'Goals per game vs an average defense, from the goal model', lvl=3), 'gf': M('Goals per game', 'off', 'off', 1, 2, '', 'This season', lvl=2), 'gf6': M('Goals, last 6', 'off', 'off', 1, 2, '', 'Per game', lvl=1),
 'fts': M('Failed to score', 'off', 'off', 0, 0, '%', 'Matches without a goal', lvl=1),
 'dff': M('Defense rating', 'def', 'def', 0, 2, '', 'Goals allowed per game vs an average attack, from the goal model', lvl=3), 'ga': M('Goals allowed', 'def', 'def', 0, 2, '', 'Per game this season', lvl=2), 'ga6': M('Goals allowed, last 6', 'def', 'def', 0, 2, '', 'Per game', lvl=1),
 'cs': M('Clean sheets', 'def', 'def', 1, 0, '%', 'Matches without conceding', lvl=1), 'ppg': M('Points per match', 'basic', 'both', 1, 2, '', 'Three for a win, one for a draw', lvl=0)}
MLBM = {
 'rpg': M('Runs per game', 'off', 'off', 1, 2, '', 'Season average', lvl=3), 'obp': M('On-base rate', 'off', 'off', 1, 3, '', 'Hits plus walks per plate appearance', lvl=3),
 'hrg': M('Home runs per game', 'off', 'off', 1, 2, '', 'Season average', lvl=2), 'avg': M('Batting average', 'off', 'off', 1, 3, '', 'Hits per at-bat', lvl=1),
 'bbg': M('Walks per game', 'off', 'off', 1, 2, '', 'Drawn by the hitters', lvl=1), 'kg': M('Strikeouts per game', 'off', 'off', 0, 2, '', 'By the hitters. Fewer is better', lvl=1),
 'spera': M('Starters\u2019 ERA', 'sp', 'def', 0, 2, '', 'Earned runs per 9 innings by the starting pitchers', lvl=3), 'spip': M('Innings per start', 'sp', 'def', 1, 2, '', 'How deep the starters go. Fewer innings means more bullpen', lvl=2),
 'spk9': M('Starters\u2019 strikeouts per 9', 'sp', 'def', 1, 2, '', 'Season rate', lvl=2), 'sph9': M('Starters\u2019 hits allowed per 9', 'sp', 'def', 0, 2, '', 'Season rate', lvl=1),
 'bpera': M('Bullpen ERA', 'bp', 'def', 0, 2, '', 'Earned runs per 9 innings by the relievers', lvl=3), 'bpk9': M('Bullpen strikeouts per 9', 'bp', 'def', 1, 2, '', 'Season rate', lvl=1),
 'bph9': M('Bullpen hits allowed per 9', 'bp', 'def', 0, 2, '', 'Season rate', lvl=1),
 'rs': M('Runs per game', 'basic', 'off', 1, 2, '', 'Season average', lvl=0), 'ra': M('Runs allowed per game', 'basic', 'def', 0, 2, '', 'Season average', lvl=0), 'h9': M('Hits allowed per 9', 'basic', 'def', 0, 2, '', 'Whole staff', lvl=0),
 'hr9': M('Home runs allowed per 9', 'basic', 'def', 0, 2, '', 'Whole staff', lvl=0), 'bb9': M('Walks allowed per 9', 'basic', 'def', 0, 2, '', 'Whole staff', lvl=0),
 'k9': M('Strikeouts per 9', 'basic', 'def', 1, 2, '', 'Whole staff', lvl=0)}
MLSX = {'xgf': M('Expected goals', 'off', 'off', 1, 2, '', 'Chance quality created per match', lvl=3), 'xga': M('Expected goals allowed', 'def', 'def', 0, 2, '', 'Chance quality given up per match', lvl=3), 'tsr': M('Shot share', 'off', 'both', 1, 1, '%', 'Share of all shots in their matches', lvl=2)}

AB = {'off': 'Off', 'def': 'Def', 'st': 'ST', 'to': 'TO', 'line': 'Line', 'reb': 'Reb', 'ft': 'FT', 'pp': 'PP', 'pk': 'PK', 'g': 'Goal', 'sp': 'SP', 'bp': 'Pen'}
U = lambda *a: [dict(key=k, label=l, ab=AB[k], tip=t) for k, l, t in a]
LG = {
 'nfl': dict(label='NFL', metrics=NFLM, edge='points', units=U(('off','Offense','Passing, running, third downs, big plays'),('def','Defense','Stopping the pass, the run and big plays'),('st','Special teams','Kicks, punts and returns'),('to','Turnovers','Protecting the ball and taking it away'),('line','Pass rush and protection','Sacks made and allowed')),
   clash=[('pass','passD','Passing'),('rush','rushD','Running'),('sr','srD','Staying on schedule'),('expl','explD','Big plays'),('d3','d3D','Third down'),('rz','rzD','Red zone'),('prot','rushr','Protection vs pass rush'),('give','take','Ball security')]),
 'cfb': dict(label='College football', metrics=CFBM, edge='points', units=U(('off','Offense','SP+ offense, adjusted for schedule'),('def','Defense','SP+ defense, adjusted for schedule'),('st','Special teams','SP+ special teams')),
   clash=[('pass','passD','Passing'),('rush','rushD','Running'),('sr','srD','Staying on schedule'),('expl','explD','Big plays'),('ppo','ppoD','Finishing drives'),('hav','havD','Protection vs havoc'),('fp','fpD','Field position')]),
 'nba': dict(label='NBA', metrics=HOOPM, edge='points', units=U(('off','Shooting','Making shots'),('def','Shot defense','Making the other team miss'),('reb','Rebounding','Second chances won and denied'),('to','Turnovers','Protecting the ball and forcing mistakes'),('ft','Free throws','Getting to the line and defending without fouling')),
   clash=[('efg','efgD','Shooting'),('tp','tpD','Threes'),('tov','tovD','Ball security'),('orb','orbD','Offensive boards'),('ftr','ftrD','Free throws')]),
 'nhl': dict(label='NHL', metrics=NHLM, edge='goals', units=U(('off','5-on-5 offense','Quality chances created'),('def','5-on-5 defense','Quality chances allowed'),('pp','Power play','Scoring with the extra man'),('pk','Penalty kill','Holding on when short-handed'),('g','Goaltending','Saves above what the shots deserved')),
   clash=[('xgf','xga','5-on-5 chances'),('hdf','hda','High-danger shots'),('pp','pk','Power play vs penalty kill'),('fin','gsax','Finishing vs goaltending')]),
 'epl': dict(label='Premier League', metrics=SOCM, edge='goals', units=U(('off','Attack','Scoring'),('def','Defense','Keeping goals out')), clash=[('att','dff','Goal model rating'),('gf','ga','Goals this season'),('gf6','ga6','Goals, last 6'),('fts','cs','Blanks vs clean sheets')])}
LG['mlb'] = dict(label='MLB', metrics=MLBM, edge='runs', units=U(('off','Lineup','Getting on base, power and scoring'),('sp','Starting pitching','Earned runs and depth from the starters'),('bp','Bullpen','Earned runs from the relievers')),
   clash=[('rpg','ra','Scoring runs'),('obp','h9','Getting on base'),('hrg','hr9','Power'),('bbg','bb9','Plate discipline'),('kg','k9','Strikeouts'),('avg','sph9','Hits off the starter')])
LG['cbb'] = {**LG['nba'], 'label': 'College basketball'}
LG['mls'] = {**LG['epl'], 'label': 'MLS', 'metrics': {**SOCM, **MLSX}, 'clash': [('xgf','xga','Expected goals')] + LG['epl']['clash']}
HOW = {'nfl': 'tested', 'nba': 'tested', 'cbb': 'tested', 'cfb': 'SP+ ratings, which are already in points', 'nhl': 'MoneyPuck expected goals, converted to goals per game and pulled toward average', 'mlb': 'season run rates from box scores, pulled toward average', 'epl': 'your Dixon-Coles goal model', 'mls': 'your Dixon-Coles goal model'}

# ------------------------------------------------------------------ shared builders
def finish(lg, teams, through):
    """Rank every metric and unit across the league and write the file."""
    cfg = LG[lg]; mets = {k: dict(v) for k, v in cfg['metrics'].items()}; ty = STUDY.get(lg, {}).get('typical', {})
    for k, m in mets.items():
        if m['eng'] in ty: m['pts'] = ty[m['eng']]; hi, mid = (.75, .5) if lg == 'nfl' else (2, 1.2); m['lvl'] = 3 if m['pts'] >= hi else 2 if m['pts'] >= mid else 1
        m.pop('eng'); m.pop('pts', None)
        have = sorted(((t['m'].get(k), i) for i, t in teams.items() if t['m'].get(k) is not None), key=lambda x: x[0], reverse=bool(m['hi'])); last = None; rk = 0; m['n'] = len(have)
        for pos, (v, i) in enumerate(have, 1):
            s = round(v, m['dec'] + 1)
            if s != last: rk, last = pos, s
            teams[i]['m'][k] = [round(v, m['dec']), rk]
        for t in teams.values():
            if t['m'].get(k) is None: t['m'].pop(k, None)
    for u in cfg['units']:
        vals = [t['u'][u['key']] for t in teams.values() if t['u'].get(u['key']) is not None]
        if not vals: continue
        mean = float(np.mean(vals))
        for pos, (i, v) in enumerate(sorted(((i, t['u'][u['key']]) for i, t in teams.items() if t['u'].get(u['key']) is not None), key=lambda x: -x[1]), 1): teams[i]['u'][u['key']] = [round(v - mean, 2), pos]
        u['n'] = len(vals)
    tot = {i: round(sum(v[0] for v in t['u'].values() if isinstance(v, list)), 2) for i, t in teams.items() if any(isinstance(v, list) for v in t['u'].values())}
    for k, i in enumerate(sorted(tot, key=lambda i: -tot[i]), 1): teams[i]['rk'] = [tot[i], k]      # same numbers as the edges, so the two can't disagree
    for t in teams.values():                                      # everyone on the Players tab counts as a regular
        for c in t.get('players') or []:
            if c['role'] != 'Kicker': t.setdefault('reg', {}).setdefault(c['n'], 1)
    old = jl(os.path.join(OUT, lg + '.json'), {}) or {}
    for i, t in teams.items():                                   # ESPN down: keep what we had
        o = (old.get('teams') or {}).get(i) or {}
        for k in ('coach', 'color', 'alt', 'logo', 'rec'):
            if not t.get(k) and o.get(k): t[k] = o[k]
        if lg == 'nhl' and not t.get('form') and o.get('form'): t['form'] = o['form']
    st = STUDY.get(lg); out = dict(league=lg, label=cfg['label'], updated=NOW.isoformat(timespec='seconds'), through=str(through), edge=cfg['edge'], how=HOW[lg], units=cfg['units'], clash=cfg['clash'], metrics=mets,
        home={'nfl': STUDY['nfl']['homeEdge'], 'nba': STUDY['nba']['homeEdge'], 'cbb': STUDY['cbb']['homeEdge'], 'cfb': 2.5, 'nhl': .2, 'mlb': .15, 'epl': .24, 'mls': .3}[lg],
        vn=VN.get(lg), pstudy=PSTUDY.get(lg, {}).get('pos', {}).get('ALL'),
        study={k: st[k] for k in ('games', 'seasons', 'heldOut', 'heldOutGames', 'winners', 'homeTeam')} if st else None, teams=teams)
    if not teams: raise RuntimeError('no teams')
    p = os.path.join(OUT, lg + '.json'); json.dump(clean(out), open(p + '.t', 'w'), separators=(',', ':'), ensure_ascii=False, allow_nan=False); os.replace(p + '.t', p)
    log(f'{lg}: {len(teams)} teams through {through}, {os.path.getsize(p) // 1024} KB, coaches {sum(bool(t.get("coach")) for t in teams.values())}')

def form(games, me):
    """games: [{d, h, a, hs, as, n (neutral), ot}] oldest first -> record splits + last 10"""
    g = [x for x in games if me in (x['h'], x['a'])]; g.sort(key=lambda x: x['d']); R = []; sp = {k: [0, 0, 0] for k in ('all', 'home', 'road', 'l10')}
    for x in g:
        home = x['h'] == me; f, o = (x['hs'], x['as']) if home else (x['as'], x['hs']); r = 0 if f > o else 1 if f < o else 2
        if r == 1 and x.get('ot'): r = 2
        R.append([x['d'], x['a'] if home else x['h'], 'N' if x.get('n') else 'H' if home else 'A', 'W' if f > o else 'L' if f < o else 'D', int(f), int(o), 1 if x.get('ot') else 0])
        if x.get('cup'): continue
        sp['all'][r] += 1
        if not x.get('n'): sp['home' if home else 'road'][r] += 1
    for x in R[-10:]: sp['l10'][0 if x[3] == 'W' else 2 if x[3] == 'D' or (x[3] == 'L' and x[6]) else 1] += 1
    k = 0
    for x in reversed(R):
        if x[3] != R[-1][3]: break
        k += 1
    f = lambda v: '-'.join(map(str, v if v[2] or HOCKEYISH[0] else v[:2]))
    return dict(rec={a: f(v) for a, v in sp.items()}, streak=(R[-1][3] + str(k)) if R else None, pf=rd(np.mean([x[4] for x in R]), 2) if R else None, pa=rd(np.mean([x[5] for x in R]), 2) if R else None, g=R[-10:], n=len(R), all=R)
HOCKEYISH = [False]

def add_form(teams, games):
    byrec = {}
    for i, t in teams.items(): t['form'] = form(games, i); R = t['form'].pop('all'); byrec[i] = R; w = sum(x[3] == 'W' for x in R); t['_p'] = w / len(R) if R else 0
    for i, t in teams.items():                                   # record against winning teams, and this season's meetings
        v = [x for x in byrec[i] if x[1] in teams and teams[x[1]]['_p'] > .5]; t['form']['vsW'] = f"{sum(x[3]=='W' for x in v)}-{sum(x[3]!='W' for x in v)}"; t['_R'] = byrec[i]
    for t in teams.values():
        t['h2h'] = {}
        for x in t.pop('_R'): t['h2h'].setdefault(x[1], []).append([x[0], x[2], x[4], x[5]])
        t['h2h'] = {k: v for k, v in t['h2h'].items() if k in teams}; t.pop('_p')

def hist(teams, lg, key=lambda i, t: i):
    H = dash('ratings_hist.json').get(lg) or {}
    for i, t in teams.items():
        h = H.get(key(i, t)) or []
        if h: pick = sorted(set(list(range(len(h) - 1, -1, -3)))); t['hist'] = [[h[j][0], h[j][1]] for j in pick]; t['power'] = [h[-1][1], h[-1][2]]

VN, VSK = {}, {'nfl': 4, 'cfb': 4, 'nba': 32, 'cbb': 4, 'nhl': 32}            # no MLB: hitters face a pitcher, not a position            # ranked teams per position; games of "average" mixed in (player_study.py)
def bucket(lg, p):
    p = (p or '').upper()
    if lg in ('nfl', 'cfb'): return {'FB': 'RB', 'HB': 'RB'}.get(p, p)
    if lg == 'nhl': return p if p in ('D', 'G') else 'F'
    return 'C' if p.startswith('C') else 'G' if p.endswith('G') else 'F'

def vs_position(lg, teams, G, pos2):
    """How tough each defense is on each position, 1 = toughest. Compares what it allowed with what those same
    offenses get from that position in their other games, so a soft schedule doesn't flatter it."""
    col = {'QB': ('pass_yds', 3), 'RB': ('rush_yds', 6), 'WR': ('rec_yds', 9), 'TE': ('rec_yds', 9)} if lg in ('nfl', 'cfb') else {'F': ('goals', 3), 'D': ('goals', 3)} if lg == 'nhl' else {p: ('pts', 3) for p in 'GFC'}
    off, rows = collections.defaultdict(lambda: [0, 0.]), []
    for g in G.values():
        for tid, t in g['t'].items():
            tot = dict.fromkeys(col, 0.)
            for x in t['p']:
                b = bucket(lg, x[1] or pos2.get(x[0]))
                if b in col: tot[b] += float(x[col[b][1]] or 0)
            for b, v in tot.items(): off[tid, b][0] += 1; off[tid, b][1] += v; rows.append((t.get('opp'), tid, b, v))
    D = collections.defaultdict(lambda: [0, 0., 0.])
    for opp, tid, b, v in rows:
        n, tot = off[tid, b]
        if opp in teams and n >= 3: x = D[opp, b]; x[0] += 1; x[1] += v; x[2] += (tot - v) / (n - 1)
    VN[lg] = {}
    for b, (c, _) in col.items():
        L = []
        for i in teams:
            n, al, ex = D.get((i, b), (0, 0, 0))
            if n >= 3 and ex > 0: m = ex / n * VSK[lg]; L.append(((al + m) / (ex + m), i))
        VN[lg][f'{b}.{c}'] = len(L)
        for k, (_, i) in enumerate(sorted(L), 1): teams[i].setdefault('vsp', {})[f'{b}.{c}'] = k

def traded(lg, last, names):
    """{player id: new team id}. last: {player id: (YYYYMMDD, team id, position)} from his newest box score. Jan 1 2027: box scores keep a man on his
    old team until he plays for the new one. The injury list knows first: its only entry for that name is on another team and newer than his
    last game. Football needs the same position too (two Justin Jeffersons). Same rule as the Streak Board and the dashboard's fantasy file."""
    feed, box, out = {}, {}, {}
    for v in ((dash('injuries.json').get(lg) or {}).get('players') or {}).values(): feed.setdefault(v.get('name'), []).append(v)
    for p in last: box.setdefault(names.get(p), []).append(p)
    for n, f in feed.items():
        q = box.get(n) or []
        if len(f) != 1 or len(q) != 1: continue
        v, (d, t, pos) = f[0], last[q[0]]; played = dt.datetime.strptime(d, '%Y%m%d').replace(hour=12, tzinfo=dt.timezone.utc).timestamp()
        if v.get('teamId') and str(v['teamId']) != t and (v.get('since') or 0) > played and (lg not in ('nfl', 'cfb') or bucket(lg, v.get('pos')) == bucket(lg, pos)): out[q[0]] = str(v['teamId'])
    return out

def players(lg, teams):
    """Top players from the dashboard's box-score cache: season average, last-5 line, and who they line up against."""
    C = dash(f'{lg}_box_cache.json'); G = C.get('games') or {}; names = C.get('names') or {}; pos2 = C.get('pos') or {}; by = {}; opp = {(tid, g['d']): t.get('opp') for g in G.values() for tid, t in g['t'].items()}; me = [None]; last = {}
    for gid, g in sorted(G.items(), key=lambda kv: kv[1]['d']):
        for tid, t in g['t'].items():
            for r in t['p']: by.setdefault(tid, {}).setdefault(r[0], []).append((g['d'], r)); last[r[0]] = (g['d'], tid, r[1] or pos2.get(r[0]) or '')
    now = {p: x[1] for p, x in last.items()}; mv = traded(lg, last, names); now.update(mv)
    for p, tid in mv.items(): log(f'{lg} moved: {names[p]} {last[p][1]} -> {tid}')
    gp = collections.Counter(t for g in G.values() for t in g['t'])
    av = lambda rows, i: sum(float(r[i] or 0) for _, r in rows) / len(rows)
    L5 = lambda rows, i: [[rd(r[i] or 0, 1), opp.get((me[0], d)), str(d)] for d, r in rows[-5:]]
    def card(pid, rows, role, stats, main, label, cat=None): return dict(id=pid, n=names.get(pid, '?'), p=(rows[-1][1][1] or pos2.get(pid) or role), role=role, gp=len(rows), s=stats, l5=L5(rows, main), l5n=label, cat=cat)
    use = {}
    for tid, t in teams.items():
        me[0] = tid; P = by.get(tid) or {}; seen = {p: use[p] for p in P if p in use and last[p][1] != tid}; days = sorted({d for rows in P.values() for d, _ in rows}); recent = set(days[-(4 if lg in ('nfl', 'cfb') else 8):])
        act = {p: r for p, r in P.items() if now[p] == tid and any(d in recent for d, _ in r)}; out = []     # now: a man who changed teams leaves the old team's list
        if lg in ('nfl', 'cfb'):
            rec = lambda p, i: sum(float(r[i] or 0) for d, r in P[p] if d in set(days[-3:]))
            isp = lambda p, *w: ((P[p][-1][1][1] or pos2.get(p) or '').upper() in w)
            top = lambda i, w, n: [p for p in sorted((p for p in act if isp(p, *w)), key=lambda p: -(rec(p, i) * 1.0 + av(P[p], i))) if av(P[p], i) > 0][:n]
            for p in top(3, ('QB',), 1): r = P[p]; out.append(card(p, r, 'Quarterback', [['Pass yds', fx(av(r, 3), 0)], ['Pass TD', fx(av(r, 4), 1)], ['Rush yds', fx(av(r, 6), 0)]], 3, 'pass yards', ['QB', 'pass_yds']))
            for p in top(6, ('RB', 'FB'), 1): r = P[p]; out.append(card(p, r, 'Running back', [['Rush yds', fx(av(r, 6), 0)], ['Carries', fx(av(r, 5), 1)], ['Catches', fx(av(r, 8), 1)]], 6, 'rush yards', ['RB', 'rush_yds']))
            for k, p in enumerate(top(9, ('WR',), 2)): r = P[p]; out.append(card(p, r, 'Receiver' if not k else 'Second receiver', [['Rec yds', fx(av(r, 9), 0)], ['Catches', fx(av(r, 8), 1)], ['Targets', fx(av(r, 11), 1)] if lg == 'nfl' else ['Rec TD', fx(av(r, 10), 1)]], 9, 'receiving yards', ['WR', 'rec_yds']))
            for p in top(9, ('TE',), 1): r = P[p]; out.append(card(p, r, 'Tight end', [['Rec yds', fx(av(r, 9), 0)], ['Catches', fx(av(r, 8), 1)], ['Rec TD', fx(av(r, 10), 1)]], 9, 'receiving yards', ['TE', 'rec_yds']))
            for p, r in P.items(): use[p] = av(r, 5) + av(r, 8) + av(r, 2) / 2
        elif lg in ('nba', 'cbb'):
            b = lambda x: 'C' if x.startswith('C') else 'G' if x.endswith('G') else 'F'
            for k, p in enumerate(sorted(act, key=lambda p: -av(P[p], 3) * min(1, len(P[p]) / max(1, .35 * gp[tid])))[:6]):
                r = P[p]; out.append(card(p, r, ['Top scorer', 'Second scorer', 'Third scorer', 'Fourth scorer', 'Fifth scorer', 'Sixth scorer'][k], [['Pts', fx(av(r, 3))], ['Reb', fx(av(r, 4))], ['Ast', fx(av(r, 5))], ['Min', fx(av(r, 2), 0)]], 3, 'points', [b((r[-1][1][1] or 'F').upper()), 'pts']))
            for p, r in P.items(): use[p] = av(r, 2)
        elif lg == 'mlb':
            bat = [p for p in act if (P[p][-1][1][1] or '') not in ('SP', 'RP')]; tot = lambda p, i: sum(float(r[i] or 0) for _, r in P[p])
            pa = lambda p: tot(p, 2) + tot(p, 7); val_ = lambda p: (tot(p, 3) + tot(p, 7) + 1.5 * tot(p, 6) + .5 * tot(p, 4)) / max(1, pa(p)) * min(1, pa(p) / 250)
            for k, p in enumerate(sorted((p for p in bat if pa(p) >= 60), key=lambda p: -val_(p))[:4]):
                r = P[p]; ab, h, bb = tot(p, 2), tot(p, 3), tot(p, 7)
                out.append(card(p, r, ['Top bat', 'Second bat', 'Third bat', 'Fourth bat'][k], [['AVG', f'{h / ab:.3f}'.lstrip('0') if ab else '.000'], ['OBP', f'{(h + bb) / max(1, ab + bb):.3f}'.lstrip('0')], ['HR', fx(tot(p, 6), 0)], ['RBI', fx(tot(p, 5), 0)]], 3, 'hits'))
            for p, r in P.items(): use[p] = (tot(p, 2) + tot(p, 9) / 3) / max(1, len(r))
        else:
            sk = [p for p in act if (P[p][-1][1][1] or '') != 'G']; pt = lambda p: av(P[p], 3) + av(P[p], 4)
            for k, p in enumerate(sorted(sk, key=lambda p: -pt(p) * min(1, len(P[p]) / max(1, .35 * gp[tid])))[:4]):
                r = [(d, list(x) + [x[3] + x[4]]) for d, x in P[p]]; out.append(card(p, r, ['Top scorer', 'Second scorer', 'Third scorer', 'Fourth scorer'][k], [['Goals', fx(sum(x[3] for _, x in r), 0)], ['Assists', fx(sum(x[4] for _, x in r), 0)], ['Shots/g', fx(av(r, 5))]], 10, 'points', ['D' if (r[-1][1][1] or '').endswith('D') else 'F', 'goals']))
            go = sorted((p for p in act if (P[p][-1][1][1] or '') == 'G'), key=lambda p: -sum(r[2] for d, r in P[p] if d in recent))[:1]
            for p in go:
                r = [(d, x) for d, x in P[p] if x[2] > 1]; sv, ga, mi = (sum(x[i] for _, x in r) for i in (6, 7, 2))
                if sv + ga: c = card(p, r, 'Goalie', [['Save %', f'{sv / (sv + ga):.3f}'.lstrip('0')], ['GAA', fx(ga / mi * 60, 2)], ['Starts', len(r)]], 7, 'goals allowed'); out.append(c)
            for p, r in P.items(): use[p] = av(r, 2)
        t['players'] = out; use.update(seen)                       # a man who played for two teams: his newest one counts, whichever team came up first
        # regulars, by name: who counts as a key injury. In at least a third of the team's games, with a real share of the work
        kp = lambda p: (P[p][-1][1][1] or pos2.get(p) or '').upper(); lim = lambda p: 12 if kp(p) == 'QB' else 4 if lg in ('nfl', 'cfb') else 24 if lg in ('nba', 'cbb') else 3 if lg == 'mlb' else 17
        t['reg'] = {names[p]: rd(use.get(p, 0), 1) for p, r in P.items() if p in names and len(r) >= .33 * gp[tid] and use.get(p, 0) >= lim(p) and not (lg == 'nhl' and kp(p) == 'G') and not (lg == 'mlb' and kp(p) in ('SP', 'RP'))}
    for p, t2 in mv.items():                                       # a regular on his old team counts as one on the new team
        o = (teams.get(last[p][1]) or {}).get('reg') or {}
        if t2 in teams and names[p] in o: teams[t2]['reg'][names[p]] = o.pop(names[p])
    if lg in VSK: vs_position(lg, teams, G, pos2)
    return use

def injuries(lg, teams, use):
    """Dashboard injury feed (NFL, NBA); ESPN for the rest. Sorted by how much the player actually plays."""
    out = collections.defaultdict(list); I = (dash('injuries.json').get(lg) or {}).get('players') or {}
    byname = {}
    for i, t in teams.items(): byname.setdefault(i, {})
    C = dash(f'{lg}_box_cache.json').get('names') or {}; pid = {}
    for p, n in C.items():
        if p in use: pid.setdefault(n, p)
    for x in I.values():
        if x['status'] not in ('Active',) and x['teamId'] in teams: out[x['teamId']].append([x['name'], x['pos'], x['status']])
    if not I and lg in ('nhl', 'mlb', 'epl', 'mls'):
        for t in ((espn(f'https://site.api.espn.com/apis/site/v2/sports/{PATH[lg]}/injuries') or {}).get('injuries') or []):
            for x in t.get('injuries') or []:
                if str(t.get('id')) in teams: a = x.get('athlete') or {}; out[str(t['id'])].append([a.get('displayName', '?'), (a.get('position') or {}).get('abbreviation', ''), x.get('status', '')])
    for i, t in teams.items():
        L = [x + [rd(use.get(pid.get(x[0]), 0), 1)] for x in out.get(i, [])]
        rank = {'QB': 3, 'LT': 1, 'OT': 1, 'CB': 1, 'DE': 1, 'EDGE': 1, 'LB': .9, 'S': .9, 'DT': .8, 'G': .7, 'C': .7}
        L.sort(key=lambda x: -(x[3] + (rank.get(x[1], .2) if lg == 'nfl' else 0))); t['inj'] = L[:14]

def coaches(lg, teams, want):
    """Coach name, seasons and career record from ESPN, refreshed weekly. NFL comes from the schedule file instead."""
    cache = jl(os.path.join(OUT, 'coaches.json'), {}) or {}; c = cache.setdefault(lg, {}); n = 0; stale = str(TODAY - dt.timedelta(days=6))
    for i in [x for x in teams if x in want] + [x for x in teams if x not in want]:
        if (c.get(i) or {}).get('at', '') >= stale or n >= 130: continue
        L = espn(f'https://sports.core.api.espn.com/v2/sports/{CORE[lg]}/seasons/{CSEASON[lg]}/teams/{i}/coaches?lang=en&region=us')
        if ESPN_OK is False: break
        n += 1; it = (L or {}).get('items') or []
        if not it: continue
        cid = it[0]['$ref'].split('/coaches/')[1].split('?')[0]; d = espn(f'https://sports.core.api.espn.com/v2/sports/{CORE[lg]}/coaches/{cid}?lang=en&region=us') or {}; R = {}
        if not d.get('lastName'): continue
        for r in d.get('careerRecords') or []:
            x = espn(r['$ref']) or {}
            if x.get('summary'): R[x.get('name') or x.get('id')] = x['summary']
        s = sorted({int(x['$ref'].split('/seasons/')[1].split('/')[0]) for x in d.get('coachSeasons') or []})
        c[i] = dict(n=f"{d.get('firstName','')} {d['lastName']}".strip(), exp=d.get('experience'), rec=R, at=str(TODAY), id=cid)
    json.dump(cache, open(os.path.join(OUT, 'coaches.json'), 'w'), indent=0, ensure_ascii=False)
    tidy = lambda s: s[:-2] if s and s.count('-') == 2 and s.endswith('-0') else s
    for i, t in teams.items():
        x = c.get(i)
        if x: R = x['rec']; t['coach'] = dict(n=x['n'], exp=x.get('exp'), career=tidy(R.get('Total') or R.get('Regular Season') or R.get('overall')), post=tidy(R.get('Postseason') or R.get('Post Season')), id=x.get('id'))

def espn_teams(lg):
    j = espn(f'https://site.api.espn.com/apis/site/v2/sports/{PATH[lg]}/teams?limit=1000'); out = {}
    try:
        for t in j['sports'][0]['leagues'][0]['teams']:
            t = t['team']; L = {x['rel'][-1]: x['href'] for x in t.get('logos') or [] if x.get('rel')}; out[t['id']] = dict(abbr=t.get('abbreviation'), name=t.get('displayName'), short=t.get('shortDisplayName') or t.get('name'), color=t.get('color'), alt=t.get('alternateColor'), logo=L.get('default') or next(iter(L.values()), None))
    except Exception: pass
    return out
def decorate(lg, teams):
    for i, m in espn_teams(lg).items():
        if i in teams:
            for k, v in m.items():
                if v and (k in ('color', 'alt', 'logo') or not teams[i].get(k)): teams[i][k] = v
def slate_ids(lg):
    return {t for g in (jl(os.path.join(OUT, 'slate.json'), {}) or {}).get('games', []) if g['lg'] == lg for t in (g['h'], g['a'])}

# ------------------------------------------------------------------ leagues
NFLT = json.load(open(os.path.join(HERE, 'nfl_teams.json')))     # nflverse abbreviation -> ESPN id, names, colors
def nfl():
    r, m = E.nfl_games(download(f'https://github.com/nflverse/nflverse-data/releases/download/pbp/play_by_play_{FALL}.parquet', f'pbp{FALL}.parquet'))
    sch = pd.read_csv(download('https://github.com/nflverse/nflverse-data/releases/download/schedules/games.csv', 'games.csv'), low_memory=False)
    S = STUDY['nfl']; lam = {tuple(k.split('.')): v for k, v in S['shrink'].items()}; v = E.vectors(r, 'nfl', lam); pu = S['perUnit']; teams = {}
    o = r.groupby('team').sum(numeric_only=True); d = r.groupby('opp').sum(numeric_only=True); n = r.groupby('team').size()
    done = sch[(sch.season == FALL) & sch.home_score.notna()]; ID = {a: t['id'] for a, t in NFLT.items()}
    pf = collections.defaultdict(list)
    for g in done[done.game_type == 'REG'].itertuples(): pf[g.home_team].append((g.home_score, g.away_score)); pf[g.away_team].append((g.away_score, g.home_score))
    for a, t in NFLT.items():
        O, D, k = o.loc[a], d.loc[a], n[a]; q = lambda x, a_, b_, s=1: s * x[a_] / x[b_] if x[b_] else None
        mm = {'pass': q(O,'passE','passN'), 'rush': q(O,'rushE','rushN'), 'sr': q(O,'sr','n',100), 'expl': q(O,'ex','n',100), 'd3': q(O,'c3','t3',100), 'rz': q(O,'rztd','rz',100),
              'passD': q(D,'passE','passN'), 'rushD': q(D,'rushE','rushN'), 'srD': q(D,'sr','n',100), 'explD': q(D,'ex','n',100), 'd3D': q(D,'c3','t3',100), 'rzD': q(D,'rztd','rz',100),
              'st': O.ste / k, 'fg': q(O,'fgm','fga_',100), 'punt': O.punt / k, 'ko': O.ko / k, 'take': D.to / k, 'give': O.to / k, 'prot': q(O,'sk','db',100), 'rushr': q(D,'sk','db',100),
              'ypg': O.yds / k, 'oypg': D.yds / k, 'ppg': np.mean([x[0] for x in pf[a]]), 'opp': np.mean([x[1] for x in pf[a]])}
        P = {k2: pu[k2] * v[a].get(k2, 0) for k2 in pu}; s = lambda *ks: sum(P[x] for x in ks)
        teams[t['id']] = dict(abbr=t['abbr'], name=t['name'], short=t['short'], color=t['color'], alt=t['alt'], conf=t['div'], logo=f"https://a.espncdn.com/i/teamlogos/nfl/500/{t['abbr'].lower()}.png",
            m={k2: num(x) for k2, x in mm.items()}, u={'off': s('pass.off','rush.off','sr.off','expl.off','d3.off','rz.off'), 'def': s('pass.def','rush.def','sr.def','expl.def','d3.def','rz.def'), 'st': P['st'], 'to': s('to.off','to.def'), 'line': s('sack.off','sack.def')})
    add_form(teams, [dict(d=g.gameday, h=ID[g.home_team], a=ID[g.away_team], hs=g.home_score, **{'as': g.away_score}, n=g.location == 'Neutral') for g in done.itertuples()])
    hist(teams, 'nfl', lambda i, t: {'LAR': 'LA', 'WSH': 'WAS'}.get(t['abbr'], t['abbr'])); use = players('nfl', teams); defenders(teams, ID); injuries('nfl', teams, use)
    # head coaches: every game since 1999
    past = sch[sch.home_score.notna()]; cur = sch[sch.season == FALL]; W = collections.defaultdict(lambda: dict(reg=[0,0,0], post=[0,0], seas=set(), tm=collections.defaultdict(set), vs=collections.defaultdict(lambda: [0,0,0]), ats=[0,0,0]))
    for g in past.itertuples():
        for me, op, f, a_, tm, sp in ((g.home_coach, g.away_coach, g.home_score, g.away_score, g.home_team, g.spread_line), (g.away_coach, g.home_coach, g.away_score, g.home_score, g.away_team, -g.spread_line)):
            w = W[me]; x = 0 if f > a_ else 1 if f < a_ else 2; w['vs'][op][x] += 1; w['seas'].add(g.season); w['tm'][tm].add(g.season)
            if g.game_type == 'REG': w['reg'][x] += 1
            else: w['post'][min(x, 1)] += 1
            if g.season == FALL and sp == sp: c = f - a_ - sp; w['ats'][0 if c > 0 else 1 if c < 0 else 2] += 1
    J = lambda v: '-'.join(map(str, v if len(v) < 3 or v[2] else v[:2]))
    for a, i in ID.items():
        g = cur[(cur.home_team == a) | (cur.away_team == a)]; g = g[g.home_score.notna() | (g.gameday >= str(TODAY - dt.timedelta(days=1)))]; nx = g[g.home_score.isna()].head(1); g = nx if len(nx) else g.tail(1); g = g.iloc[0]
        n_ = g.home_coach if g.home_team == a else g.away_coach; w = W[n_]
        alias = {'LV': ['LV','OAK'], 'LAC': ['LAC','SD'], 'LA': ['LA','STL']}.get(a, [a]); yrs = sorted(set().union(*[w['tm'][x] for x in alias]) | {FALL})
        teams[i]['coach'] = dict(n=n_, exp=len(w['seas'] | {FALL}), career=J(w['reg']), post=J(w['post']), here=yrs[0], ats=J(w['ats']), vs={k2: J(x) for k2, x in w['vs'].items() if k2 in set(cur.home_coach) | set(cur.away_coach)}, since=1999 if min(w['seas'] | {FALL}) == 1999 else None)
    finish('nfl', teams, f"week {int(m.order.max())}")

def defenders(teams, ID):
    """Top pass rusher, ball hawk and the kicker, from play-by-play credits."""
    cols = ['season_type','week','defteam','posteam','sack_player_id','half_sack_1_player_id','half_sack_2_player_id','qb_hit_1_player_id','qb_hit_2_player_id','interception_player_id','pass_defense_1_player_id','pass_defense_2_player_id','kicker_player_id','field_goal_result','kick_distance','play_type']
    p = pd.read_parquet(os.path.join(PQ, f'pbp{FALL}.parquet'), columns=cols); p = p[p.season_type == 'REG']
    ro = pd.read_parquet(download(f'https://github.com/nflverse/nflverse-data/releases/download/rosters/roster_{FALL}.parquet', f'roster{FALL}.parquet')).drop_duplicates('gsis_id', keep='last').set_index('gsis_id')
    cnt = lambda c, w=1., q=None: (p if q is None else p[q])[[c]].dropna().groupby(c).size() * w
    add = lambda *s: pd.concat(s).groupby(level=0).sum()
    sk = add(cnt('sack_player_id'), cnt('half_sack_1_player_id', .5), cnt('half_sack_2_player_id', .5)); hit = add(cnt('qb_hit_1_player_id'), cnt('qb_hit_2_player_id')); it = cnt('interception_player_id'); pd_ = add(cnt('pass_defense_1_player_id'), cnt('pass_defense_2_player_id'))
    fg = p[p.field_goal_result.notna()]; fa = fg.groupby('kicker_player_id').size(); fm = fg[fg.field_goal_result == 'made'].groupby('kicker_player_id').size(); lng = fg[fg.field_goal_result == 'made'].groupby('kicker_player_id').kick_distance.max()
    wk = p.week.max()
    for a, i in ID.items():
        R = ro[ro.team == a].index; mk = lambda pid, role, s, pos=None: dict(id=str(ro.espn_id[pid]).split('.')[0], n=ro.full_name[pid], p=pos or ro.position[pid], role=role, s=s, l5=None)
        g = lambda S, x: float(S.get(x, 0)); add_ = []
        if len(R):
            b = max(R, key=lambda x: (g(sk, x) + .25 * g(hit, x))); add_.append(mk(b, 'Pass rusher', [['Sacks', fx(g(sk, b), 1)], ['QB hits', fx(g(hit, b), 0)]]))
            b = max((x for x in R if x != b), key=lambda x: (2 * g(it, x) + g(pd_, x))); add_.append(mk(b, 'Ball hawk', [['INT', fx(g(it, b), 0)], ['Pass break-ups', fx(g(pd_, b), 0)]]))
            K = [x for x in R if g(fa, x) >= 3]
            if K: last = p[p.kicker_player_id.isin(K) & (p.posteam == a) & (p.play_type == 'field_goal')]; b = last.kicker_player_id.iloc[-1] if len(last) else max(K, key=lambda x: g(fa, x)); add_.append(mk(b, 'Kicker', [['FG', f'{int(g(fm, b))}/{int(g(fa, b))}'], ['Long', fx(g(lng, b), 0)]]))
        teams[i]['players'] += add_

def hoops(lg):
    f = {'nba': ('hoopr-nba-data/main/nba', 'nbatb'), 'cbb': ('hoopR-mbb-data/main/mbb', 'cbbtb')}[lg]; y = FALL + 1
    p = download(f'https://raw.githubusercontent.com/sportsdataverse/{f[0]}/team_box/parquet/team_box_{y}.parquet', f'{f[1]}{y}.parquet'); r, m = E.hoop_games(p)
    S = STUDY[lg]; lam = {tuple(k.split('.')): v for k, v in S['shrink'].items()}
    n = r.groupby('team').size(); keep = set(n[n >= (3 if lg == 'cbb' else 1)].index)
    v = E.vectors(r, lg, lam); pu = S['perUnit']; o = r.groupby('team').sum(numeric_only=True); d = r.groupby('opp').sum(numeric_only=True); info = r.drop_duplicates('team', keep='last').set_index('team'); teams = {}
    cb = dash('cbbd.json').get('teams') or {}; rk = dash(f'{lg}_ranks.json').get('teams') or {}
    ids = [t for t in sorted(keep) if (t in cb if lg == 'cbb' and cb else True)]
    for t in ids:
        O, D, k, I = o.loc[t], d.loc[t], n[t], info.loc[t]; q = lambda x, a, b, s=100: s * x[a] / x[b] if x[b] else None; P = {x: pu[x] * v[t].get(x, 0) for x in pu}; poss = (O.poss + D.poss) / 2
        teams[t] = dict(abbr=I.team_abbreviation, name=I.team_display_name, short=I.team_short_display_name, color=I.team_color, alt=I.team_alternate_color, logo=I.team_logo, conf=(cb.get(t) or {}).get('conf'),
            m={x: num(z) for x, z in {'efg': q(O,'efgN','fga'), 'tp': q(O,'tpm','tpa'), 'tpr': q(O,'tpa','fga'), 'efgD': q(D,'efgN','fga'), 'tpD': q(D,'tpm','tpa'), 'blk': O.blocks / k, 'orb': q(O,'orb','orch'), 'orbD': q(D,'orb','orch'), 'tov': q(O,'to','poss'), 'tovD': q(D,'to','poss'),
               'ftr': q(O,'ftm','fga'), 'ftrD': q(D,'ftm','fga'), 'ppg': O.pts / k, 'opp': O.opts / k, 'ortg': 100 * O.pts / poss, 'drtg': 100 * O.opts / poss, 'pace': poss / k}.items()},
            u={'off': P['efg.off'], 'def': P['efg.def'], 'reb': P['orb.off'] + P['orb.def'], 'to': P['tov.off'] + P['tov.def'], 'ft': P['ftr.off'] + P['ftr.def']})
    sf = {'nba': 'hoopr-nba-data/main/nba/schedules/parquet/nba', 'cbb': 'hoopR-mbb-data/main/mbb/schedules/parquet/mbb'}[lg]; neutral, cup = set(), set()
    try:   # the box scores don't say which games were on a neutral court, or which was the NBA Cup final (not in the standings)
        sc = pd.read_parquet(download(f'https://raw.githubusercontent.com/sportsdataverse/{sf}_schedule_{y}.parquet', f'{lg}sched{y}.parquet')); sc['game_id'] = sc.game_id.astype(str)
        neutral = set(sc[sc.neutral_site == True].game_id); cup = set(sc[sc.notes_headline.fillna('').str.contains('NBA Cup Championship')].game_id)
    except Exception as e: log(f'{lg}: no schedule file, neutral courts unknown ({e})')
    add_form(teams, [dict(d=str(g.game_date)[:10], h=g.home, a=g.away, hs=g.hs, n=str(g.game_id) in neutral, cup=str(g.game_id) in cup, **{'as': g.as_}) for g in m.itertuples()])
    hist(teams, lg, (lambda i, t: t['abbr']) if lg == 'nba' else (lambda i, t: i)); use = players(lg, teams); injuries(lg, teams, use)
    for i, t in teams.items(): t['conf'] = t['conf'] or ''
    coaches(lg, teams, slate_ids(lg)); finish(lg, teams, str(m.game_date.max())[:10])
nba, cbb = (lambda: hoops('nba')), (lambda: hoops('cbb'))

def cfb():
    B = 'https://raw.githubusercontent.com/sportsdataverse/cfbfastR-data/main/'
    s = pd.read_parquet(download(f'{B}schedules/parquet/cfb_schedules_{FALL}.parquet', f'cfbs{FALL}.parquet')); inf = pd.read_parquet(download(f'{B}team_info/parquet/cfb_team_info_{FALL}.parquet', f'cfbi{FALL}.parquet')); inf['team_id'] = inf.team_id.astype(int).astype(str); inf = inf.set_index('team_id')
    C = dash('cfbd.json')['teams']; rk = dash('cfb_ranks.json').get('teams') or {}; teams = {}
    done = s[s.home_points.notna() & (s.completed == True)]; gl = []
    for g in done.itertuples(): gl.append(dict(d=(pd.Timestamp(g.start_date) - pd.Timedelta(hours=6)).strftime('%Y-%m-%d'), h=str(int(g.home_id)), a=str(int(g.away_id)), hs=g.home_points, **{'as': g.away_points}, n=bool(g.neutral_site)))
    for i, c in C.items():
        I = inf.loc[i] if i in inf.index else {}; o, d, sp = c.get('off') or {}, c.get('def') or {}, c.get('sp') or {}
        teams[i] = dict(abbr=(rk.get(i) or {}).get('abbr') or I.get('abbreviation'), name=f"{c['school']} {I.get('mascot', '')}".strip(), short=c['school'], color=str(I.get('color') or '').strip('#'), alt=str(I.get('alt_color') or '').strip('#'), logo=f'https://a.espncdn.com/i/teamlogos/ncaa/500/{i}.png', conf=c.get('conf'),
            m={'sr': o.get('sr'), 'expl': o.get('expl'), 'pass': o.get('pass'), 'rush': o.get('rush'), 'ppo': o.get('ppo'), 'hav': o.get('havoc'), 'fp': o.get('start'), 'srD': d.get('sr'), 'explD': d.get('expl'), 'passD': d.get('pass'), 'rushD': d.get('rush'), 'ppoD': d.get('ppo'), 'havD': d.get('havoc'), 'fpD': d.get('start'), 'st': sp.get('st')},
            u={'off': sp.get('off'), 'def': -sp['def'] if sp.get('def') is not None else None, 'st': sp.get('st')})
    add_form(teams, gl)
    for t in teams.values(): t['m']['ppg'], t['m']['opp'] = t['form']['pf'], t['form']['pa']
    hist(teams, 'cfb'); use = players('cfb', teams); injuries('cfb', teams, use); coaches('cfb', teams, slate_ids('cfb')); finish('cfb', teams, max(g['d'] for g in gl))

NHLT = json.load(open(os.path.join(HERE, 'nhl_teams.json')))
def nhl():
    mp = dash('moneypuck.json')['teams']; G = dash('nhl_box_cache.json')['games']; teams = {}; HOCKEYISH[0] = True
    L = {k: np.mean([t[k] for a, t in mp.items() if a != 'UTA']) for k in ('xgf60', 'xga60', 'ppxg60', 'pkxga60')}
    for i, t in NHLT.items():
        x = mp.get(t['abbr']) or mp.get({'UTAH': 'UTA'}.get(t['abbr'], '')) or {}; gp = x.get('gp') or 1
        # goals per game: 48 of 60 minutes at 5-on-5, about 5 on each special team; pulled toward average because half a season is noisy
        teams[i] = dict(**{k: t[k] for k in ('abbr', 'name', 'short', 'color', 'alt', 'conf')}, logo=f"https://a.espncdn.com/i/teamlogos/nhl/500/{t['abbr'].lower()}.png",
            m={'xgf': x.get('xgf60'), 'hdf': x.get('hdf60'), 'fin': x['fin'] / gp, 'cf': x.get('cfPct5'), 'xga': x.get('xga60'), 'hda': x.get('hda60'), 'pp': x.get('ppxg60'), 'pk': x.get('pkxga60'), 'gsax': x['gsax'] / gp},
            u={'off': (x['xgf60'] - L['xgf60']) * .8 * .8, 'def': -(x['xga60'] - L['xga60']) * .8 * .8, 'pp': (x['ppxg60'] - L['ppxg60']) * 5 / 60 * .6, 'pk': -(x['pkxga60'] - L['pkxga60']) * 5 / 60 * .6, 'g': x['gsax'] / gp * .35})
    gl = espn_results('nhl', dt.date(FALL, 9, 20), {k: g['d'] for k, g in G.items()})
    if gl: add_form(teams, gl)
    ga = collections.defaultdict(lambda: [0, 0, 0])
    for g in G.values():
        q = {t: sum(r[3] for r in x['p']) for t, x in g['t'].items()}
        if len(q) == 2: (a, x), (b, y) = q.items(); ga[a][0] += x; ga[a][1] += y; ga[a][2] += 1; ga[b][0] += y; ga[b][1] += x; ga[b][2] += 1
    for i, t in teams.items(): s = ga[i]; t['m']['gpg'], t['m']['gag'] = (s[0] / s[2], s[1] / s[2]) if s[2] else (None, None)
    P = dash('nhl/power.json').get('teams') or {}; nh = {'LA': 'LAK', 'NJ': 'NJD', 'SJ': 'SJS', 'TB': 'TBL', 'UTAH': 'UTA'}
    for t in teams.values():
        p = P.get(nh.get(t['abbr'], t['abbr'])); t['power'] = [p['net'], p['rank']] if p else None
    decorate('nhl', teams); use = players('nhl', teams); injuries('nhl', teams, use); coaches('nhl', teams, slate_ids('nhl')); finish('nhl', teams, dash('nhl/power.json').get('through')); HOCKEYISH[0] = False

MLBT = json.load(open(os.path.join(HERE, 'mlb_teams.json')))
def mlb():
    """Team rates from the dashboard's box scores and ESPN season splits. Starters and bullpen are split by who threw first."""
    C = dash('mlb_box_cache.json'); G = C.get('games') or {}; names = C.get('names') or {}; DS = dash('mlb_dsplits.json').get('teams') or {}
    if not G: raise RuntimeError('no MLB box scores')
    yr = max(g['d'][:4] for g in G.values()); G = {k: g for k, g in G.items() if g['d'][:4] == yr}
    T = collections.defaultdict(lambda: collections.Counter()); gl = []; starts = collections.defaultdict(list); n = collections.Counter()
    for gid, g in sorted(G.items(), key=lambda kv: kv[1]['d']):
        if any(n[t] >= 162 for t in g['t']): continue                  # a team's 163rd game on is the postseason: records and rates are regular season only
        if len(g['t']) == 2 and len({sum(float(r[4] or 0) for r in x['p'] if r[1] not in ('SP', 'RP')) for x in g['t'].values()}) == 1: continue   # box score doesn't add up
        for t in g['t']: n[t] += 1
        d = f"{g['d'][:4]}-{g['d'][4:6]}-{g['d'][6:]}"; runs = {}
        for tid, x in g['t'].items():
            t = T[tid]; t['g'] += 1; runs[tid] = sum(float(r[4] or 0) for r in x['p'] if r[1] not in ('SP', 'RP'))
            for r in x['p']:
                if r[1] in ('SP', 'RP'):
                    s = 'sp' if r[1] == 'SP' else 'bp'; t[s + 'o'] += r[9] or 0; t[s + 'er'] += r[11] or 0; t[s + 'k'] += r[10] or 0; t[s + 'h'] += r[12] or 0
                    if s == 'sp': t['gs'] += 1; starts[r[0]].append((d, tid, x.get('opp'), r))
                else: t['ab'] += r[2] or 0; t['h'] += r[3] or 0; t['hr'] += r[6] or 0; t['bb'] += r[7] or 0; t['k'] += r[8] or 0
        if len(runs) == 2 and g.get('h') in runs:
            a = next(i for i in runs if i != g['h']); gl.append(dict(d=d, h=g['h'], a=a, hs=runs[g['h']], **{'as': runs[a]}))
            T[g['h']]['ra'] += runs[a]; T[a]['ra'] += runs[g['h']]; T[g['h']]['r'] += runs[g['h']]; T[a]['r'] += runs[a]
    rate = lambda t, k, o, m=27: m * t[k] / t[o] if t[o] else None
    pk = collections.defaultdict(lambda: [0, 0, 0, 0])                 # park: runs per game at home vs on the road, half weight, half the games at home
    for x in gl: pk[x['h']][0] += x['hs'] + x['as']; pk[x['h']][1] += 1; pk[x['a']][2] += x['hs'] + x['as']; pk[x['a']][3] += 1
    env = {i: 1 + ((v[0] / v[1]) / (v[2] / v[3]) - 1) * .5 * .5 if v[1] and v[3] else 1 for i, v in pk.items()}
    L = {k: sum(t[k] for t in T.values()) for k in ('spo', 'sper', 'bpo', 'bper', 'g', 'r')}; lsp, lbp = 27 * L['sper'] / L['spo'], 27 * L['bper'] / L['bpo']; lr = L['r'] / L['g']
    teams = {}
    for i, b in MLBT.items():
        t = T.get(i)
        if not t or not t['g']: continue
        x = DS.get(i) or {}; v = lambda k: (x.get(k) or {}).get('v'); g = t['g']
        spera, bpera = rate(t, 'sper', 'spo'), rate(t, 'bper', 'bpo'); spi, bpi = t['spo'] / 3 / g, t['bpo'] / 3 / g
        mm = {'rpg': t['r'] / g, 'obp': (t['h'] + t['bb']) / max(1, t['ab'] + t['bb']), 'hrg': t['hr'] / g, 'avg': t['h'] / max(1, t['ab']), 'bbg': t['bb'] / g, 'kg': t['k'] / g,
              'spera': spera, 'spip': t['spo'] / 3 / max(1, t['gs']), 'spk9': rate(t, 'spk', 'spo'), 'sph9': rate(t, 'sph', 'spo'), 'bpera': bpera, 'bpk9': rate(t, 'bpk', 'bpo'), 'bph9': rate(t, 'bph', 'bpo'),
              'rs': t['r'] / g, 'ra': t['ra'] / g, 'h9': v('hits_allowed'), 'hr9': v('hr_allowed'), 'bb9': v('bb_allowed'), 'k9': v('k_per9')}
        # runs per game against an average team; a full season is a big sample, so the pulls toward average are light
        e = env.get(i, 1); u = {'off': (t['r'] / g / e - lr) * .8, 'sp': (lsp - spera / e) * spi / 9 * .65 if spera is not None else None, 'bp': (lbp - bpera / e) * bpi / 9 * .5 if bpera is not None else None}
        teams[i] = dict(**{k: b[k] for k in ('abbr', 'name', 'short', 'color', 'alt', 'conf')}, logo=f"https://a.espncdn.com/i/teamlogos/mlb/500/{b['abbr'].lower()}.png", m={k: num(z) for k, z in mm.items()}, u=u)
    add_form(teams, gl)
    for k, t in enumerate(sorted(teams.values(), key=lambda t: -sum(z or 0 for z in t['u'].values())), 1): t['power'] = [rd(sum(z or 0 for z in t['u'].values()), 2), k]
    for pid, S_ in starts.items():                                  # each team's starters: the page shows tonight's from ESPN's probables
        tid = S_[-1][1]; R = [s for s in S_ if s[1] == tid]; o = sum(s[3][9] for s in R); er = sum(s[3][11] for s in R)
        if tid in teams and len(R) >= 3 and o: teams[tid].setdefault('sps', {})[pid] = dict(n=names.get(pid, '?'), gs=len(R), era=rd(27 * er / o, 2), ip=rd(o / 3 / len(R), 1), k9=rd(27 * sum(s[3][10] for s in R) / o, 1),
            h9=rd(27 * sum(s[3][12] for s in R) / o, 1), l5=[[int(s[3][11]), s[2], s[0].replace('-', '')] for s in R[-5:]])
    use = players('mlb', teams); injuries('mlb', teams, use); coaches('mlb', teams, slate_ids('mlb')); finish('mlb', teams, max(g['d'] for g in gl))

def espn_results(lg, start, known=None):
    """Final scores kept in results_<lg>.json. One day per request: ESPN refuses date ranges (400) since late December 2026.
    known: {game id: YYYYMMDD} from the box scores. Any day with a game we don't have is read again (Jan 1 2027: the season opened
    Sep 29 and this started Oct 1, so 15 teams were a game or two short in their record)."""
    p = os.path.join(OUT, f'results_{lg}.json'); C = jl(p, {}) or {}; first = max(start, TODAY - dt.timedelta(days=9)) if len(C) > 50 else start; fresh = 0
    days = {first + dt.timedelta(days=k) for k in range((TODAY - first).days + 1)} | {dt.datetime.strptime(x, '%Y%m%d').date() for i, x in (known or {}).items() if i not in C}
    for d in sorted(days):
        j = espn(f'https://site.api.espn.com/apis/site/v2/sports/{PATH[lg]}/scoreboard?dates={d:%Y%m%d}&limit=500')
        if ESPN_OK is False: break
        for ev in (j or {}).get('events', []):
            c = ev['competitions'][0]; st = ev['status']['type']; q = {x['homeAway']: x for x in c['competitors']}
            if not st.get('completed') or (ev.get('season') or {}).get('type') not in (2, 3): continue
            day = (dt.datetime.strptime(ev['date'][:16], '%Y-%m-%dT%H:%M') - dt.timedelta(hours=6)).strftime('%Y-%m-%d')
            C[ev['id']] = dict(d=day, h=q['home']['team']['id'], a=q['away']['team']['id'], hs=float(q['home']['score']), **{'as': float(q['away']['score'])}, ot=int('OT' in st.get('shortDetail', '') or 'SO' in st.get('shortDetail', '')))
            fresh += 1
    log(f'{lg} results: {len(C)} games kept, {fresh} read this time')
    if fresh: json.dump(C, open(p, 'w'), separators=(',', ':'))
    return list(C.values())

def soccer(lg):
    rows = list(csv.DictReader(open(os.path.join(DASH, 'data', 'soccer', lg, 'history.csv')))); se = max(r['season'] for r in rows); R = dash(f'soccer/{lg}/ratings.json'); cur = [r for r in rows if r['season'] == se]; HOCKEYISH[0] = True
    ids = {r['hid'] for r in cur} | {r['aid'] for r in cur}; lgavg = np.mean([int(r['hg']) + int(r['ag']) for r in rows]) / 2; asa = (dash('asa_mls.json').get('teams') or {}) if lg == 'mls' else {}
    gp = collections.Counter([r['hid'] for r in cur] + [r['aid'] for r in cur]); ids = {i for i in ids if gp[i] >= 5}
    nm = {r['hid']: r['hname'] for r in cur}; teams = {}; gl = [dict(d=r['date'], h=r['hid'], a=r['aid'], hs=int(r['hg']), **{'as': int(r['ag'])}, n=r['neutral'] == '1') for r in cur]
    T = {i: R['teams'][i] for i in sorted(ids) if i in R['teams']}; ma, md = np.mean([t['att'] for t in T.values()]), np.mean([t['def'] for t in T.values()])
    for i, t in T.items():
        me = [(g['hs'], g['as']) if g['h'] == i else (g['as'], g['hs']) for g in gl if i in (g['h'], g['a'])]; f, a = [x[0] for x in me], [x[1] for x in me]; at, de = lgavg * math.exp(t['att'] - ma), lgavg * math.exp(-(t['def'] - md)); x = asa.get(i) or {}
        mm = {'att': at, 'dff': de, 'gf': np.mean(f), 'ga': np.mean(a), 'gf6': np.mean(f[-6:]), 'ga6': np.mean(a[-6:]), 'fts': 100 * np.mean([z == 0 for z in f]), 'cs': 100 * np.mean([z == 0 for z in a]), 'ppg': np.mean([3 if z > w else 1 if z == w else 0 for z, w in me])}
        if lg == 'mls': mm.update(xgf=x.get('xgf'), xga=x.get('xga'), tsr=x.get('tsr'))
        teams[i] = dict(abbr=t['abbr'], name=nm.get(i, t['team']), short=t['team'], color=None, alt=None, conf='', logo=f'https://a.espncdn.com/i/teamlogos/soccer/500/{i}.png', m={k: num(v) for k, v in mm.items()}, u={'off': at - lgavg, 'def': lgavg - de}, power=[t['rating'], 0])
    for k, t in enumerate(sorted(teams.values(), key=lambda t: -t['power'][0]), 1): t['power'][1] = k
    add_form(teams, gl)
    for t in teams.values():                                      # soccer reads W-D-L
        for k, v in t['form']['rec'].items(): w, l, d = v.split('-'); t['form']['rec'][k] = f'{w}-{d}-{l}'
    decorate(lg, teams); injuries(lg, teams, {}); coaches(lg, teams, slate_ids(lg)); HOCKEYISH[0] = False; finish(lg, teams, max(g['d'] for g in gl))
epl, mls = (lambda: soccer('epl')), (lambda: soccer('mls'))

# ------------------------------------------------------------------ saved schedule (the site asks ESPN first; this is the backup)
def slate():
    P = dash('picks.json').get('leagues') or {}; LN = dash('lines.json').get('games') or {}; G = {}; T = {l: jl(os.path.join(OUT, l + '.json'), {}) or {} for l in PATH}; find = {}
    for l, f in T.items():
        for i, t in (f.get('teams') or {}).items():
            for a in (t['abbr'], t['short'], t['name'], t['name'].split()[-1] if l == 'nfl' else None):
                if a: find.setdefault((l, a.lower()), i)
    for l in ('cfb', 'cbb'):
        for i, t in (dash(f'{l}_ranks.json').get('teams') or {}).items(): find.setdefault((l, t['team'].lower()), i)
    look = lambda l, *n: next((find[l, x.lower()] for x in n if x and (l, x.lower()) in find), None)
    for k, g in LN.items():
        l, gid = k.split('|')
        if l in PATH:
            h, a = look(l, *g['hn'], g['home']), look(l, *g['an'], g['away']); s = g['s'][-1] if g.get('s') else [0, None, None]
            if h and a: G[l, gid] = dict(lg=l, id=gid, t=g['date'], h=h, a=a, st=g.get('state') or 'pre', sp=s[1], tot=s[2])
    for l, b in P.items():
        for g in b.get('games') or []:
            if l not in PATH: continue
            h, a = look(l, g['home']), look(l, g['away']); ids = [k for k, v in G.items() if k[0] == l and {v['h'], v['a']} == {h, a} and abs((dt.date.fromisoformat(v['t'][:10]) - dt.date.fromisoformat(g['date'])).days) <= 1]
            if (l, g.get('id')) in G: ids = [(l, g['id'])]           # the game's own id first: the same two teams can meet on back-to-back days
            if not (h and a): log('slate: no match', l, g['away'], g['home']); continue
            e = G[ids[0]] if ids else G.setdefault((l, g.get('id') or f"{g['date']}-{a}-{h}"), dict(lg=l, id=g.get('id') or f"{g['date']}-{a}-{h}", t=g['date'], h=h, a=a, st='pre' if g['date'] >= str(TODAY) else 'post'))
            hp = g['win'] if look(l, g['pick']) == h else (100 - g['win'] - (g.get('draw') or 0)); sw = e['h'] != h
            e.update(p=rd(hp if not sw else 100 - hp - (g.get('draw') or 0), 1), dr=g.get('draw'), proj=(g.get('proj') or [])[::-1 if sw else 1] or None)
    try:                                                          # bowls and playoff games: who is really at home
        c = pd.read_parquet(os.path.join(PQ, f'cfbs{FALL}.parquet'), columns=['game_id', 'neutral_site']); neu = {str(int(a)) for a, b in zip(c.game_id, c.neutral_site) if b == True}
        for g in G.values():
            if g['lg'] == 'cfb' and g['id'] in neu: g['neu'] = 1
    except FileNotFoundError: pass
    lo, hi = str(TODAY - dt.timedelta(days=1)), str(TODAY + dt.timedelta(days=15)); out = sorted((g for g in G.values() if lo <= g['t'][:10] <= hi), key=lambda g: g['t'])
    json.dump(dict(updated=NOW.isoformat(timespec='seconds'), games=out), open(os.path.join(OUT, 'slate.json'), 'w'), separators=(',', ':')); log('slate:', len(out), dict(collections.Counter(g['lg'] for g in out)))

# ------------------------------------------------------------------ one small file for the dashboard's Matchup cards
EVEN = dict(nfl=.25, nba=.3, cbb=.4, cfb=.6, nhl=.03, mlb=.08, epl=.06, mls=.06)   # same "too close to call" limits as app.js
def cards():
    out = {}
    for l in PATH:
        D = jl(os.path.join(OUT, l + '.json'))
        if not D: continue
        U = D['units']; T = {}
        for i, t in D['teams'].items():
            T[i] = [(t.get('power') or [None, None])[1], t.get('color'), t.get('alt'), [(t['u'].get(u['key']) or [None])[0] if isinstance(t['u'].get(u['key']), list) else None for u in U]]
        out[l] = dict(edge=D['edge'], even=EVEN[l], u=[[u['ab'], u['label']] for u in U], t=T)
    p = os.path.join(OUT, 'cards.json'); json.dump(clean(dict(updated=NOW.isoformat(timespec='seconds'), lg=out)), open(p + '.t', 'w'), separators=(',', ':'), allow_nan=False); os.replace(p + '.t', p); log('cards:', {l: len(x['t']) for l, x in out.items()}, os.path.getsize(p) // 1024, 'KB')

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True); os.makedirs(PQ, exist_ok=True); bad = []
    for f in ('nfl', 'cfb', 'nba', 'cbb', 'nhl', 'mlb', 'epl', 'mls', 'slate', 'cards'):
        if ONLY and f not in ONLY: continue
        try: globals()[f]()
        except Exception: bad.append(f); log(f'!! {f} failed, old file kept'); traceback.print_exc(); HOCKEYISH[0] = False
    if bad: sys.exit('failed: ' + ', '.join(bad))
