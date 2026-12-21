# Football (the Beam Brackets football simulator)

A college football dynasty simulation engine driven by real data from the
[CollegeFootballData API](https://collegefootballdata.com). The goal is a
phone-friendly web app on GitHub Pages; see [features.md](../features.md).

**Current state:** a play-by-play game model fitted to real data, with a terminal front end and a phone-friendly web app (single games, series and power ratings).

## Quick start

Needs Node 22.18 or newer. The simulator has no runtime dependencies and no build step.

```sh
npm run teams                          # the 12 test teams
npm run sim -- skyline granite         # one game: away, then home
npm run sim -- forge midland --pbp --seed 7
npm run batch -- ironclad tumbleweed   # 1000 games, win % and average box score
npm run playseason -- --teams data/teams/fbs-2026.json --seed 7   # the real 2026 schedule, titles and playoff
npm run matrix                         # every team against every team
npm run validate                       # sim averages vs real FBS averages
npm run sim -- "ohio state" michigan --teams data/teams/fbs-2026.json
```

The same seed and matchup always replay the same game.

## Development

```sh
npm install          # TypeScript, for type checking only
npm run typecheck
npm test
node scripts/rankcheck.ts 2026   # the AP poll model (with and without head to head) replayed on real results, vs the real polls
node scripts/shape.ts 2026   # drives and game script, sim vs real (needs play-by-play)
npm run season -- 2026 200    # every game n times: stat and record spreads, sim vs real
```

## Refreshing data (optional, Python)

```sh
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
# set the cfbd_key environment variable to your API key, then:
.venv\Scripts\python scripts\cfbd_fetch.py 2026 --weeks 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15   # cached
.venv\Scripts\python scripts\calibrate.py 2026                   # -> data/league-2026.json
.venv\Scripts\python scripts\build_teams.py 2026                 # -> data/teams/fbs-2026.json
.venv\Scripts\python scripts\build_season.py 2026                # -> data/seasons/2026.json (alignment, talent, schedule)
.venv\Scripts\python scripts\fit_ranking.py                       # -> data/ranking.json (the AP poll model; needs the cached polls)
.venv\Scripts\python scripts\build_teams.py 2026 --no-talent      # -> fbs-2026-no-talent.json, for the web ratings toggle
.venv\Scripts\python scripts\evaluate.py 2026                    # how good are the predictions?
```

Each season has its own league file and team file; the team file records which
season it came from, so the two are always loaded together.

Downloaded CFBD files are not committed, so a fresh clone needs the
fetch step before the last three commands. `--force` re-downloads.

## Layout

| Path | What is in it |
|---|---|
| `src/engine/` | The simulation. Pure TypeScript: no files, network or console |
| `src/season/` | Seasons: schedule, standings, rankings and postseason, each swappable. Pure TypeScript |
| `src/text/` | Play descriptions, shared by any front end |
| `src/data/` | Loads JSON config from disk |
| `src/cli/` | Terminal front end |
| `src/web/` | Phone-friendly web front end |
| `data/` | League calibration, tuning knobs, team files, local CFBD cache |
| `scripts/` | Python data pipeline and evaluation; only `cfbd_fetch.py` calls CFBD |
| `docs/` | [How the model works](model.md) and [what data it needs](data.md) |

## Web app

```sh
npm run serve    # build and preview at http://localhost:8080
npm run deploy   # build and publish to GitHub Pages (the gh-pages branch)
```

No framework or bundler: TypeScript compiles to browser modules in `dist/`.
The Season page (beta) plays one season (straight through, or week by week with games to watch live) or many
seasons (title and top 25 odds, average conference records), in the browser.
The build also simulates the power ratings page, with and without roster talent (several minutes). It does this again
only when the engine, team data or game count has changed.
