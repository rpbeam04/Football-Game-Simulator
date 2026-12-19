"""
Download raw CFBD data into data/raw/cfbd/<year>/.

This is the only file in the project that talks to the API. Every response is
saved to disk, and a file that already exists is never requested again, so it
is always safe to re-run.

Usage: python scripts/cfbd_fetch.py 2026 [--weeks 3 7 11] [--only teams talent rankings games lines] [--force]
`--only` limits the download to some of those groups, for an older season that only the poll fit needs
(teams, talent, rankings and games; the betting lines grade predictions and are not used for it).
"""
import argparse
import json
from pathlib import Path

import cfbd

from cfbd_config import configuration

RAW = Path(__file__).resolve().parent.parent / "data" / "raw" / "cfbd"
GROUPS = ["teams", "talent", "rankings", "games", "lines"]


def fetch(path: Path, call, force: bool, **params) -> None:
    if path.exists() and not force:
        print(f"cached   {path.name}")
        return
    response = call(**params, _preload_content=False, _request_timeout=60)
    data = json.loads(response.raw_data)
    # Errors also come back as JSON objects; never cache one as if it were data.
    if not isinstance(data, list) or not data:
        raise SystemExit(f"No data for {path.name}: {str(data)[:200]}")
    path.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
    print(f"fetched  {path.name} ({len(data)} records)")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("year", type=int)
    parser.add_argument("--weeks", type=int, nargs="*", default=[], help="weeks of play-by-play to download")
    parser.add_argument("--only", nargs="*", choices=GROUPS, default=GROUPS, help="download only these groups")
    parser.add_argument("--force", action="store_true", help="request again even if cached")
    args = parser.parse_args()

    out = RAW / str(args.year)
    out.mkdir(parents=True, exist_ok=True)
    year, force = args.year, args.force
    wanted = set(args.only)

    with cfbd.ApiClient(configuration()) as client:
        teams = cfbd.TeamsApi(client)
        plays = cfbd.PlaysApi(client)
        betting = cfbd.BettingApi(client)
        schedule = cfbd.GamesApi(client)
        polls = cfbd.RankingsApi(client)

        # One call each returns every FBS team.
        if "teams" in wanted:
            fetch(out / "teams.json", teams.get_fbs_teams_with_http_info, force, year=year)
        if "talent" in wanted:
            fetch(out / "talent.json", teams.get_talent_with_http_info, force, year=year)

        # Every weekly poll of the season in one call. Used to fit the ranking model (fit_ranking.py).
        if "rankings" in wanted:
            fetch(out / "rankings.json", polls.get_rankings_with_http_info, force, year=year)

        # Schedule and results, plus betting lines (only used to grade predictions).
        for season_type in ("regular", "postseason"):
            if "lines" in wanted:
                fetch(out / f"lines_{season_type}.json", betting.get_lines_with_http_info, force,
                      year=year, season_type=season_type)
            if "games" in wanted:
                fetch(out / f"games_{season_type}.json", schedule.get_games_with_http_info, force,
                      year=year, season_type=season_type, classification="fbs")

        # One call per week returns every FBS play that week.
        for week in args.weeks:
            fetch(out / f"plays_week{week:02d}.json", plays.get_plays_with_http_info, force,
                  year=year, week=week, classification="fbs")


if __name__ == "__main__":
    main()
