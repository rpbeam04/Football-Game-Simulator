"""
Download NFL data from nflverse and save it in the shape the CFBD files have, in data/raw/nfl/<year>/.

This is the only NFL script that talks to the network (the files are free, there is no key or cap). Raw nflverse
tables are cached as parquet in data/raw/nflverse/<year>/ and a table that exists is never downloaded again, so
it is always safe to re-run. The converted files use the CFBD names (teams.json, games_regular.json,
games_postseason.json, plays_week01.json ..., lines_regular.json), so playdata.py, fit.py, calibrate.py and the
other scripts read them unchanged when the LEAGUE environment variable is "nfl".

Usage: python scripts/nfl_fetch.py 2024 2025 [--force] [--games-only] [--logos]   (needs `pip install nflreadpy`)
"""
import argparse
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "data" / "raw" / "nflverse"
OUT = ROOT / "data" / "raw" / "nfl"

# Divisions have been the same since 2002. The conference of each team never changed.
DIVISIONS = {
    "AFC East": ["BUF", "MIA", "NE", "NYJ"], "AFC North": ["BAL", "CIN", "CLE", "PIT"],
    "AFC South": ["HOU", "IND", "JAX", "TEN"], "AFC West": ["DEN", "KC", "LV", "LAC"],
    "NFC East": ["DAL", "NYG", "PHI", "WAS"], "NFC North": ["CHI", "DET", "GB", "MIN"],
    "NFC South": ["ATL", "CAR", "NO", "TB"], "NFC West": ["ARI", "SF", "SEA", "LA"],
}
# nflverse files every season under today's abbreviation. Names as the team was called that year: (first year, name).
ERA_NAMES = {
    "LV": [(1995, "Oakland Raiders", "OAK"), (2020, "Las Vegas Raiders", "LV")],
    "LAC": [(1961, "San Diego Chargers", "SD"), (2017, "Los Angeles Chargers", "LAC")],
    "LA": [(1995, "St. Louis Rams", "STL"), (2016, "Los Angeles Rams", "LA")],
    "WAS": [(1937, "Washington Redskins", "WAS"), (2020, "Washington Football Team", "WAS"), (2022, "Washington Commanders", "WAS")],
}

# the schedule files keep the abbreviation of the year; the play-by-play uses today's
TODAY = {"OAK": "LV", "SD": "LAC", "STL": "LA"}

PERSONAL = {"Unnecessary Roughness", "Roughing the Passer", "Face Mask", "Horse Collar Tackle", "Hip Drop Tackle",
            "Unsportsmanlike Conduct", "Illegal Blindside Block", "Lowering the Head to Make Forcible Contact",
            "Taunting", "Leverage"}
FALSE_START = {"False Start"}
OFFSIDE = {"Defensive Offside", "Offensive Offside", "Neutral Zone Infraction", "Encroachment"}


def slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def era_name(abbr: str, year: int, current: str) -> tuple[str, str]:
    """(name, abbreviation) the team had that season."""
    name, short = current, abbr
    for first, label, code in ERA_NAMES.get(abbr, []):
        if year >= first:
            name, short = label, code
    return name, short


def table(name: str, year: int, loader, force: bool):
    """A nflverse table for one season, from the parquet cache when it is there."""
    path = CACHE / str(year) / f"{name}.parquet"
    if path.exists() and not force:
        import polars as pl
        print(f"cached   {name} {year}")
        return pl.read_parquet(path)
    frame = loader([year])
    path.parent.mkdir(parents=True, exist_ok=True)
    frame.write_parquet(path)
    print(f"fetched  {name} {year} ({frame.height} rows)")
    return frame


def number(value, default=0):
    return default if value is None or value != value else value


def penalty_of(row: dict, text: str):
    """(simulated name or None, on the defense) for an enforced penalty."""
    kind = row["penalty_type"]
    on_defense = row["penalty_team"] == row["defteam"]
    if kind in FALSE_START:
        return "falseStart", False
    if kind in OFFSIDE:
        return "offside", True
    if kind == "Offensive Holding":
        return "holding", False
    if kind in ("Defensive Pass Interference", "Offensive Pass Interference"):
        return "interference", kind.startswith("Defensive")
    if kind in PERSONAL:
        return "personalFoul", on_defense
    return None, on_defense


def convert_play(row: dict, names: dict, scores: dict) -> dict | None:
    """One nflverse play as a CFBD play, or None for rows that are not plays (period ends, deleted plays)."""
    kind, desc = row["play_type"], row["desc"] or ""
    if row["play_deleted"] == 1 or kind is None and not row["timeout"]:
        return None
    offense, defense = row["posteam"], row["defteam"]
    if not offense and not row["timeout"]:
        return None
    seconds = int(number(row["quarter_seconds_remaining"], 0))
    out = {
        "gameId": row["game_id"], "driveNumber": int(number(row["drive"], 0)), "playNumber": int(row["play_id"]),
        "offense": names[offense] if offense else None, "defense": names[defense] if defense else None,
        "home": names[row["home_team"]], "away": names[row["away_team"]],
        "period": int(row["qtr"]), "clock": {"minutes": seconds // 60, "seconds": seconds % 60},
        "yardsToGoal": int(number(row["yardline_100"], 50)), "down": int(number(row["down"], 0)),
        "distance": int(number(row["ydstogo"], 0)), "yardsGained": int(number(row["yards_gained"], 0)),
        "scoring": False, "playType": "", "playText": "",
        "offenseScore": int(number(row["posteam_score_post"], 0)), "defenseScore": int(number(row["defteam_score_post"], 0)),
        "offenseTimeouts": int(number(row["posteam_timeouts_remaining"], 3)),
        "defenseTimeouts": int(number(row["defteam_timeouts_remaining"], 3)),
    }
    if row["timeout"] == 1 and kind in (None, "no_play"):
        team = names.get(row["timeout_team"], row["timeout_team"])
        minutes, secs = divmod(seconds, 60)
        out.update(playType="Timeout", playText=f"Timeout {team}, clock {minutes:02d}:{secs:02d}")
        return out

    if kind in ("pass", "qb_spike") and row["passer_player_id"]:
        out["passer"] = row["passer_player_id"]  # the quarterback; names come from the rosters
    if kind == "pass" and row["receiver_player_id"]:
        out["target"] = row["receiver_player_id"]  # the intended receiver, caught or not
    if kind == "run" and row["rusher_player_id"] and not row["qb_scramble"]:
        out["rusher"] = row["rusher_player_id"]

    touchdown = row["touchdown"] == 1
    offense_td = touchdown and row["td_team"] == offense
    special = bool(row["punt_attempt"] or row["kickoff_attempt"] or row["field_goal_attempt"])
    flag = None
    accepted = row["penalty"] == 1 and "enforced" in desc.lower()
    if accepted and kind not in ("kickoff", "punt", "field_goal", "extra_point"):
        name, on_defense = penalty_of(row, desc)
        if name == "personalFoul" and kind in ("run", "pass"):
            out["foul"] = {"onDefense": on_defense}  # the play stands and the foul is added to it
        else:
            out.update(playType="Penalty", playText="", scoring=False)
            if name and not special:
                out["penalty"] = {"name": name, "onDefense": on_defense,
                                  "yards": int(number(row["penalty_yards"], 0)) if name == "interference" else None}
            return out

    if kind == "run" or (kind == "pass" and row["qb_scramble"] == 1):
        out["yardsGained"] = int(number(row["yards_gained"], 0))
        if row["fumble_lost"] == 1:
            out.update(playType="Fumble Return Touchdown" if touchdown and not offense_td else "Fumble Recovery (Opponent)",
                       playText="rush, fumbled")
        elif row["fumble"] == 1:
            out.update(playType="Fumble Recovery (Own)", playText="rush, fumbled")
        else:
            out.update(playType="Rushing Touchdown" if offense_td else "Rush", playText="rush")
    elif kind == "qb_kneel":
        out.update(playType="Rush", playText="kneel")
    elif kind == "qb_spike":
        out.update(playType="Pass Incompletion", playText="spike")
    elif kind == "pass":
        if row["sack"] == 1:
            if row["fumble_lost"] == 1:
                out.update(playType="Fumble Return Touchdown" if touchdown and not offense_td else "Fumble Recovery (Opponent)",
                           playText="sacked, fumbled")
            else:
                out.update(playType="Sack", playText="sacked")
        elif row["interception"] == 1:
            out.update(playType="Interception Return Touchdown" if touchdown and not offense_td else "Interception",
                       playText="pass intercepted")
        elif row["complete_pass"] == 1:
            if row["fumble_lost"] == 1:
                out.update(playType="Fumble Return Touchdown" if touchdown and not offense_td else "Fumble Recovery (Opponent)",
                           playText="pass complete, fumbled")
            elif row["fumble"] == 1:
                out.update(playType="Fumble Recovery (Own)", playText="pass complete, fumbled")
            else:
                out.update(playType="Passing Touchdown" if offense_td else "Pass Reception", playText="pass complete")
        else:
            out.update(playType="Pass Incompletion", playText="pass incomplete")
    elif kind == "punt":
        gross, back = row["kick_distance"], int(number(row["return_yards"], 0))
        blocked = row["punt_blocked"] == 1
        text = "punt blocked" if blocked or gross is None or gross != gross else f"punt for {int(gross)} yds, returns for {back} yds"
        if row["touchback"] == 1:
            text += ", touchback"
        returned = touchdown and row["td_team"] == defense
        out.update(playType="Punt Return Touchdown" if returned else "Punt", playText=text)
    elif kind == "kickoff":
        returned = touchdown and row["td_team"] == defense
        out.update(playType="Kickoff Return Touchdown" if returned else "Kickoff", playText="kickoff")
        if "onside" in desc.lower():
            out["onside"] = True  # the late-game rules (context_fit.py) fit when teams try it and how often it works
    elif kind == "field_goal":
        result = row["field_goal_result"]
        out.update(playType="Field Goal Good" if result == "made" else "Blocked Field Goal" if result == "blocked"
                   else "Field Goal Missed", playText="field goal")
    elif kind == "extra_point":
        good = row["extra_point_result"] == "good"
        out.update(playType="Extra Point", playText="kick attempt good" if good else "kick attempt failed")
    elif kind == "no_play":
        out.update(playType="Penalty" if row["penalty"] == 1 else "No Play")
    else:
        return None
    if row["two_point_attempt"] == 1:
        out.update(playType="Two Point Attempt", playText="two point attempt")
    out["scoring"] = bool(touchdown or row["field_goal_result"] == "made" or row["safety"] == 1)
    return out


def clock_text(value) -> str:
    return value or ""


def convert(year: int, force: bool, games_only: bool = False) -> None:
    import nflreadpy as nfl
    import polars as pl

    plays = None if games_only else table("pbp", year, nfl.load_pbp, force)
    schedule = table("schedule", year, nfl.load_schedules, force)
    schedule = schedule.with_columns(pl.col("home_team").replace(TODAY), pl.col("away_team").replace(TODAY))
    teams = table("teams", 0, lambda _: nfl.load_teams(), force)
    current = {r["team_abbr"]: r for r in teams.to_dicts()}
    abbrs = sorted(set(schedule["home_team"].to_list()) | set(schedule["away_team"].to_list()))
    eras = {a: era_name(a, year, current[a]["team_name"]) for a in abbrs}
    names = {a: eras[a][0] for a in abbrs}
    out = OUT / str(year)
    out.mkdir(parents=True, exist_ok=True)

    division = {a: d for d, members in DIVISIONS.items() for a in members}
    team_rows = [{
        "id": i, "school": names[a], "abbreviation": eras[a][1], "slug": slug(current[a]["team_name"]), "conference": division[a][:3], "division": division[a][4:],
        "classification": "nfl", "color": current[a]["team_color"], "alternateColor": current[a]["team_color2"],
        "logos": [current[a]["team_logo_squared"]],
    } for i, a in enumerate(abbrs)]
    (out / "teams.json").write_text(json.dumps(team_rows, separators=(",", ":")), encoding="utf-8")

    regular_weeks = int(schedule.filter(pl.col("game_type") == "REG")["week"].max())
    regular, post, lines = [], [], {"regular": [], "postseason": []}
    for g in schedule.to_dicts():
        played = g["home_score"] is not None
        is_regular = g["game_type"] == "REG"
        week = g["week"] if is_regular else g["week"] - regular_weeks
        row = {
            "id": g["game_id"], "season": year, "week": week, "seasonType": "regular" if is_regular else "postseason",
            "startDate": f"{g['gameday']}T{g['gametime'] or '13:00'}", "neutralSite": g["location"] == "Neutral",
            "conferenceGame": division[g["home_team"]][:3] == division[g["away_team"]][:3],
            "divisionGame": bool(g["div_game"]), "gameType": g["game_type"], "completed": played,
            "homeTeam": names[g["home_team"]], "awayTeam": names[g["away_team"]],
            "homeConference": division[g["home_team"]][:3], "awayConference": division[g["away_team"]][:3],
            "homePoints": g["home_score"], "awayPoints": g["away_score"], "overtime": bool(g["overtime"]),
            "roof": g["roof"], "surface": g["surface"],
        }
        (regular if is_regular else post).append(row)
        if g["spread_line"] is not None:
            # nflverse: positive = home favored. CFBD lines are the home team's spread, negative = favored.
            lines["regular" if is_regular else "postseason"].append({
                "id": g["game_id"], "week": week, "homeTeam": row["homeTeam"], "awayTeam": row["awayTeam"],
                "homeScore": g["home_score"], "awayScore": g["away_score"], "lines": [{"spread": -g["spread_line"]}]})
    for name, rows in (("games_regular", regular), ("games_postseason", post),
                       ("lines_regular", lines["regular"]), ("lines_postseason", lines["postseason"])):
        (out / f"{name}.json").write_text(json.dumps(rows, separators=(",", ":")), encoding="utf-8")

    if games_only:
        print(f"{year}: {len(regular)} regular and {len(post)} postseason games -> {out.relative_to(ROOT)}")
        return
    by_week = {}
    columns = plays.columns
    needed = ["game_id", "play_id", "drive", "play_type", "desc", "posteam", "defteam", "home_team", "away_team",
              "qtr", "quarter_seconds_remaining", "yardline_100", "down", "ydstogo", "yards_gained", "touchdown",
              "td_team", "field_goal_result", "extra_point_result", "two_point_attempt", "penalty", "penalty_type",
              "penalty_team", "penalty_yards", "timeout", "timeout_team", "posteam_score_post", "defteam_score_post",
              "posteam_timeouts_remaining", "defteam_timeouts_remaining", "kick_distance", "return_yards", "touchback",
              "punt_blocked", "punt_attempt", "kickoff_attempt", "field_goal_attempt", "sack", "interception",
              "complete_pass", "fumble", "fumble_lost", "qb_scramble", "safety", "week", "play_deleted", "passer_player_id", "passer_player_name",
              "receiver_player_id", "receiver_player_name", "rusher_player_id", "rusher_player_name"]
    for column in needed:
        if column not in columns:
            plays = plays.with_columns(pl.lit(None).alias(column))
    passers = {}  # quarterback id -> name, for the quarterback ratings (fit_qb.py)
    carriers = {}  # rusher and receiver id -> name, for the rusher and receiver ratings (fit_skill.py)
    last = {}  # timeouts have no team with the ball in the data: they take the teams of the play before
    for row in plays.select(needed).to_dicts():
        play = convert_play(row, names, {})
        if row["passer_player_id"]:
            passers[row["passer_player_id"]] = row["passer_player_name"]
        for who in ("receiver", "rusher"):
            if row[f"{who}_player_id"]:
                carriers[row[f"{who}_player_id"]] = row[f"{who}_player_name"]
        if not play:
            continue
        if play["offense"]:
            last[play["gameId"]] = play
        elif play["gameId"] in last:
            before = last[play["gameId"]]
            play.update({k: before[k] for k in ("offense", "defense", "offenseScore", "defenseScore")})
        else:
            continue
        by_week.setdefault(int(row["week"]), []).append(play)
    for week, rows in sorted(by_week.items()):
        (out / f"plays_week{week:02d}.json").write_text(json.dumps(rows, separators=(",", ":")), encoding="utf-8")
    full = {r["gsis_id"]: r["full_name"] for r in table("rosters", year, nfl.load_rosters, force).to_dicts() if r["gsis_id"]}
    passers = {pid: full.get(pid) or name for pid, name in passers.items()}  # full names, as the player files have them
    (out / "passers.json").write_text(json.dumps(passers, separators=(",", ":")), encoding="utf-8")
    roster = {r["gsis_id"]: r for r in table("rosters", year, nfl.load_rosters, force).to_dicts() if r["gsis_id"]}
    carriers = {pid: {"name": (roster.get(pid) or {}).get("full_name") or name, "position": (roster.get(pid) or {}).get("position")}
                for pid, name in carriers.items()}
    (out / "carriers.json").write_text(json.dumps(carriers, separators=(",", ":")), encoding="utf-8")
    print(f"{year}: {len(regular)} regular and {len(post)} postseason games, "
          f"{sum(len(v) for v in by_week.values())} plays -> {out.relative_to(ROOT)}")
    if 2016 <= year <= 2025:
        write_participation(year, out, force)


def write_participation(year: int, out: Path, force: bool) -> None:
    """Who was on the field for each play (nflverse participation, 2016 and later), for the line and defense ratings (fit_lineup.py):
    participation.json = {players: [[gsis id, position, name], ...], games: {game id: {play id: [offense indexes, defense indexes]}}}."""
    import nflreadpy as nfl
    import polars as pl
    frame = table("participation", year, nfl.load_participation, force)  # before 2023 it has no positions: the rosters give them
    for column in ("offense_positions", "defense_positions"):
        if column not in frame.columns:
            frame = frame.with_columns(pl.lit(None).alias(column))
    rows = frame.select(["nflverse_game_id", "play_id", "offense_players", "defense_players", "offense_positions", "defense_positions"]).to_dicts()
    people = {r["gsis_id"]: r for r in table("rosters", year, nfl.load_rosters, force).to_dicts() if r["gsis_id"]}
    roster = {who: r["position"] for who, r in people.items()}
    index, positions, games = {}, {}, {}
    for row in rows:
        if not row["offense_players"] or not row["defense_players"]:
            continue
        sides = []
        for side in ("offense", "defense"):
            ids, spots = row[f"{side}_players"].split(";"), (row[f"{side}_positions"] or "").split(";")
            sides.append([index.setdefault(who, len(index)) for who in ids])
            for i, who in enumerate(ids):
                positions.setdefault(who, spots[i] if i < len(spots) and spots[i] else roster.get(who) or "")
        games.setdefault(row["nflverse_game_id"], {})[str(int(float(row["play_id"])))] = sides
    ordered = sorted(index, key=index.get)
    (out / "participation.json").write_text(json.dumps({"players": [[who, positions.get(who, ""), (people.get(who) or {}).get("full_name") or ""] for who in ordered], "games": games},
                                                       separators=(",", ":")), encoding="utf-8")
    print(f"{year}: participation for {sum(len(g) for g in games.values())} plays, {len(ordered)} players")


def fetch_logos(force: bool) -> None:
    """Today's team logos (ESPN's 500 pixel PNGs with transparent backgrounds, listed in the nflverse teams table) as data/nfl/logos/<slug>.png and <slug>-dark.png (for dark backgrounds); a franchise keeps its logo for every season. The squared logos nflverse hosts are cropped and have solid backgrounds."""
    import urllib.request
    import nflreadpy as nfl

    out = ROOT / "data" / "nfl" / "logos"
    out.mkdir(parents=True, exist_ok=True)
    for team in nfl.load_teams().to_dicts():
        # the plain logo goes on light colors; ESPN's "500-dark" version goes on dark ones (the pages pick by the color behind it)
        for suffix, folder in (("", "500"), ("-dark", "500-dark")):
            path = out / f"{slug(team['team_name'])}{suffix}.png"
            if path.exists() and not force:
                continue
            url = team["team_logo_espn"].replace("/500/", f"/{folder}/")
            with urllib.request.urlopen(url, timeout=60) as response:
                path.write_bytes(response.read())
            print(f"logo     {path.name}")
    try:  # trim each logo to its artwork and fit it in a square (the pages show them at most about 120 pixels wide; needs Pillow, skipped without it)
        from PIL import Image
    except ImportError:
        return
    for path in out.glob("*.png"):
        image = Image.open(path).convert("RGBA")
        box = image.getchannel("A").point(lambda a: 255 if a > 8 else 0).getbbox()
        art = image.crop(box) if box else image
        side = 256
        scale = (side * 0.94) / max(art.size)
        art = art.resize((max(1, round(art.width * scale)), max(1, round(art.height * scale))), Image.LANCZOS)
        square = Image.new("RGBA", (side, side), (0, 0, 0, 0))
        square.paste(art, ((side - art.width) // 2, (side - art.height) // 2), art)
        square.save(path, optimize=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("years", type=int, nargs="*")
    parser.add_argument("--logos", action="store_true", help="download the team logos to data/nfl/logos")
    parser.add_argument("--force", action="store_true", help="download again even if cached")
    parser.add_argument("--games-only", action="store_true", help="schedules and results only, no play-by-play (for the strength fit)")
    args = parser.parse_args()
    for year in args.years:
        convert(year, args.force, args.games_only)
    if args.logos:
        fetch_logos(args.force)


if __name__ == "__main__":
    main()
