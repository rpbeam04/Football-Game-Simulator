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
