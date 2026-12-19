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
as the title game: now `title_games` in `build_season.py`, which picks the late conference game whose two teams played one more conference game than their conference's usual count, and in a divided conference the one late cross-division game if the count finds none; 2021 lost its AAC and Big 12 title games to the old rule). The Season page can play any year listed in `SEASON_YEARS` (`src/web/main.ts`) and `OLDER_SEASONS`
(`scripts/build_web.ts`); the playoff is today's 12-team format applied to that year's teams.
Talent exists from 2015, returning production from 2016 and Kalman priors only for 2022 and later (a season without priors runs
without the filter). 2005 calls every pass "Pass", so `modernize` reads how it ended from the play text. Player data: 2025, 2024, 2021 and 2016 have usage and defensive stats; 2011 uses season passing, rushing and receiving stats.
2005 and 2007 have too few stats and no roster positions, so `build_players.py` reads the names from the play-by-play text
(`text_players`: "X pass complete to Y", "X rush for", kickers and punters, and defenders credited with sacks, interceptions
and pass breakups, since tacklers are not named; their position shows as DEF). That covers 119 teams in 2005 and 113 in 2007;
the rest use team names. Older positions are missing or wrong, so for seasons without usage the script classifies by what a
player did: a passer threw ten or more passes (or any, if listed QB) and more than he caught; anyone else is a back or a
receiver by his own carries against catches (a listed FB, TE, WR or RB is kept). 2005 lists no positions, so it has no TEs.
CFBD's 2005 player box scores have no defensive stats and its season defensive stats are empty.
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

Week 0: CFBD numbers the opening games before the first full week as week 1. `week_of` in `scripts/build_season.py` moves week 1 games more than 10 days before the first week 2 game to stage `week-0` (2016, 2021, 2024-2026 have one), so no team plays twice in a week; the season plays it as its own stage with its own poll.

Logos: `python scripts/cfbd_fetch.py 2026 --only allteams` lists every team with its logo links, and `python scripts/fetch_logos.py` downloads the 96 px FBS and FCS logos from the CFBD image server to `data/logos/<school>.png` and `<school>-dark.png` (532 files, 4 MB; the 2026 logos are used for every season). `logo()` in `src/web/dom.ts` takes the dark-background version when the logo sits on a dark color (a team's own color by default, white on plain pages) and falls back to the other version, then to the abbreviation. A few FCS opponents of older seasons have no logo in the download (Northeastern, Savannah State, Saint Francis) and keep the abbreviation.
