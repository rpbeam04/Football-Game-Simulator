# Data from CFBD

Only `scripts/cfbd_fetch.py` calls the API. Responses are cached in
`data/raw/cfbd/<year>/`; the engine only reads the processed JSON.

## Used now (7 calls per season, plus 1 per week of play-by-play)

The poll fit (`fit_ranking.py`) also needs the four poll inputs of earlier seasons (2022-2024, and only the rankings of 2021, for
last season's finish): `cfbd_fetch.py <year> --only teams talent rankings games` is 5 calls without the betting lines.

| Endpoint | Used for |
|---|---|
| `/plays` | league averages in `data/league-<year>.json` (`calibrate.py`) and team ratings (`fit.py`) |
| `/talent` | the starting point for each team's ratings |
| `/games` | neutral sites and game weeks, and the real schedule in `data/seasons/<year>.json` (`build_season.py`) |
| `/teams/fbs` | names, abbreviations, conferences and divisions, colors |
| `/lines` | grading predictions only (`evaluate.py`); never an input |
| `/rankings` | the weekly AP poll, which the ranking model is fitted to and checked against; never an input to a game |

`build_teams.py` turns these into `data/teams/fbs-<year>.json`. See
[model.md](model.md) for the method.

SP+ and season stat totals were tried and are no longer used.

## Players

`cfbd_fetch.py <year> --only roster usage defense` is 3 calls (`roster`: every FBS player; `usage`: each offensive player's share of
the team's rushes and passes; `defense`: season tackles and sacks). Seasons before about 2013 have no usage or defensive stats:
`--only offense` (passing, rushing and receiving season stats, 3 calls) stands in for usage, and defenders are drawn from the
roster by position group. `python scripts/build_players.py <year>` writes `data/players/<year>.json`. 2026 and 2011 are built.

## Older seasons (2005, 2007, 2011, 2016, 2021, 2024 and 2025 are built)

`cfbd_fetch.py 2011 --only teams rankings games --weeks 1 2 ... 15` (about 18 calls) plus `--only rankings` for 2010 (last season's final poll).
Then `calibrate.py 2011`, `build_teams.py 2011` and `build_season.py 2011`. Differences before about 2014: play types are named
differently (`modernize` in `playdata.py` rewrites them), there is no talent file (everyone counts as average talent, so
ratings come from plays alone), no returning production, no Kalman priors (`strength` is empty, so the season runs without the
filter), and title games carry no notes (`build_season.py` treats a late same-conference game in a conference with divisions
as the title game). The Season page can play any year listed in `SEASON_YEARS` (`src/web/main.ts`) and `OLDER_SEASONS`
(`scripts/build_web.ts`); the playoff is today's 12-team format applied to that year's teams.
Talent exists from 2015, returning production from 2016 and Kalman priors only for 2022 and later (a season without priors runs
without the filter). 2005 calls every pass "Pass", so `modernize` reads how it ended from the play text. Player data: 2025, 2024,
2021 and 2016 have usage and defensive stats; 2011 and 2007 use season passing, rushing and receiving stats (2007 names only the
87 teams those stats cover, the rest use team names); 2005 has almost no player stats, so it has no player file.
`node scripts/rankcheck.ts <year>` replays real results through the poll model (week 1 poll, real top 25 matched: 2005 22, 2007 20,
2016 21, 2021 21, 2024 19, 2025 22). `node scripts/rankcheck.ts 2011` replays the real results through the poll model (21.3 of the real top 25, rank error 4.7,
about as good as 2025-26 although the model was fitted on 2022-26).

## Needed for later phases

| Need | Endpoint (client method) |
|---|---|
| Real results, for rating updates and testing | `get_games` |
| Stadiums and home-field strength | `get_venues` |
| Better preseason priors: returning production | `get_returning_production` |
| Recruiting and transfer portal | `get_team_recruiting_rankings`, `get_recruits`, `get_transfer_portal` |
| Rosters and player usage, for named players and box scores | `get_roster`, `get_player_usage`, `get_player_season_stats` |
| Coaching carousel | `get_coaches` |
| Drive-level model, if ever needed | `get_drives` |
