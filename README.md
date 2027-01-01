# War Room

Today's games, and a full-screen comparison for each one: who is stronger on offense, defense, special teams and the rest, measured in points.

Live: https://kfarris85.github.io/war-room/

## Files

| File | What it does |
| --- | --- |
| `index.html`, `app.css`, `app.js` | The whole site. No build step. |
| `sw.js` | Offline copy. Bump `CACHE` and the two `?v=` in `index.html` on every release. |
| `scripts/build.py` | Writes `data/<league>.json` (stats, players, coaches, form, injuries) and `data/slate.json` (backup schedule). |
| `scripts/engine.py` | Opponent adjustment and the turn-stats-into-points math. |
| `scripts/study.py` | The test behind the weights. Run by hand once a season; writes `data/study.json`. |
| `scripts/player_study.py` | The test behind the player matchup tags. An opponent-adjusted projection was tried and left out: the gain was under 1%. Writes `data/player_study.json`. |
| `scripts/check.py` | Compares the output with your model records, CollegeBasketballData and Fox Sports. A failed check stops the deploy. |
| `.github/workflows/site.yml` | Build, check, deploy. 4 times a day and on every push. No secrets. |

## Where the numbers come from

- Team and player stats: `kfarris85/dashboard/data`, nflverse, hoopR, cfbfastR.
- Schedule, live scores, logos, coaches (except NFL): ESPN. NFL coaches come from the nflverse schedule file, 1999 on.
- Win chance and projected score: your dashboard's `picks.json`.

## How each league's edges are measured

| League | Method |
| --- | --- |
| NFL, NBA, college basketball | Opponent-adjusted stats, weighted by how well they predicted past margins (`data/study.json`) |
| College football | SP+ offense, defense and special teams, already in points |
| NHL | MoneyPuck expected goals converted to goals per game. The small-sample discounts are judgment calls |
| Premier League, MLS | Attack and defense ratings from your Dixon-Coles model |

Edges use season numbers and do not know who is injured.

## Run it locally

```bash
git clone --depth 1 https://github.com/kfarris85/dashboard _dash
pip install numpy pandas pyarrow
python3 scripts/build.py _dash _pq data && python3 scripts/check.py _dash data
python3 -m http.server 8000
```

Statistical info, not betting advice.

**Playoff stakes (NFL):** the card line and the table on Who's stronger read `root` in the dashboard's `data/season_sim.json` (nightly, 100,000 seasons with the NFL tiebreakers).

## Used by the dashboard

`data/cards.json` is a small file (about 35 KB) with each team's power rank and area ratings. The Game Center's Matchup view draws its cards from it and links here with `?from=dash`, which turns the back button into "Dashboard".

**Self-learning:** once a month (workflow **Relearn weights**, `scripts/relearn.py`) the NFL, NBA and college basketball stat weights are re-tested on this season's games. New weights go live only if they clearly win on games neither set has seen. Each check is logged in `data/study.json` under `learn`.
- Dark only since Dec 24 2026. Job failures email the owner through a GitHub issue (scripts/notify.py). The dashboard repo's nightly Page Test opens this site too.
- **News tab** (Dec 30, 2026): every matchup, fight and tournament page has one. It reads ESPN's news feed when the tab opens (kept 10 minutes). Stories tied to this game come first, then each team's own; roundups that tag more than eight teams, old previews and highlight clips from other games are left out. Betting stories hide with the "no odds" switch.
- **Retro look** (Dec 31, 2026; black-border trading cards): a switch at the bottom of the game list, shared with the dashboard and Streak Board (`mgc_retro`). Colors are under `html.retro` in app.css.
- **Pick with its record and Pick sheet** (Jan 1, 2027): `applyPicks()` attaches the dashboard's live `picks.json` to each game (`g.pk`), by game id, else by team names; `slate.json` is the backup for the win chance. `pickBox()` draws the pick on the cards and the matchup page; its squares come from `shown` in the dashboard's `model_eval.json`. `#/sheet/<date>` is the Pick sheet (`gapOf()`, `sheetOf()`): points for football and basketball, win chance for the rest. All of it hides with the "no odds" switch.
