"""
Build the NFL player file of a season from the cached nflverse tables: data/nfl/players/<year>.json (the same shape as data/players).
Needs the venv with nflreadpy and polars (rosters are downloaded once and cached beside the play by play). Players only give the
simulation names to put on plays; they never change a result.

Each team gets weighted lists to draw from, each entry [name, jersey, position, weight...]:
  pass    passers: pass attempts (including sacks)
  rush    ball carriers: carries
  target  pass catchers: targets
  defend  defenders: [name, jersey, position, tackles, sacks] (an assisted tackle counts half, a shared sack half)
  kicker, punter: the player with the most kicks and punts
The names, jerseys and positions come from the season's roster file (the player's last team of the year; a player who changed
teams is placed by the plays he made).

Usage: python scripts/build_players_nfl.py 2024 [2023 ...]
"""
import argparse
import json
from collections import defaultdict
from pathlib import Path

import nflreadpy as nfl
import polars as pl

from nfl_fetch import CACHE, TODAY, slug, table

OUT = Path(__file__).resolve().parent.parent / "data" / "nfl" / "players"
TACKLES = [("solo_tackle_1_player_id", 1), ("solo_tackle_2_player_id", 1), ("assist_tackle_1_player_id", 0.5), ("assist_tackle_2_player_id", 0.5),
           ("assist_tackle_3_player_id", 0.5), ("assist_tackle_4_player_id", 0.5), ("tackle_with_assist_1_player_id", 1), ("tackle_with_assist_2_player_id", 1)]
SACKS = [("sack_player_id", 1), ("half_sack_1_player_id", 0.5), ("half_sack_2_player_id", 0.5)]
KEEP = 40  # entries per list, the most used


def build(year: int) -> dict:
    plays = table("pbp", year, nfl.load_pbp, False).filter(pl.col("play_type").is_in(["pass", "run", "punt", "field_goal", "extra_point", "kickoff"]) | pl.col("sack").eq(1))
    roster = {r["gsis_id"]: r for r in table("rosters", year, nfl.load_rosters, False).to_dicts() if r["gsis_id"]}
    current = {r["team_abbr"]: slug(r["team_name"]) for r in table("teams", 0, lambda _: nfl.load_teams(), False).to_dicts()}
    team_of = lambda abbr: current.get(TODAY.get(abbr, abbr))

    def info(pid):
        r = roster.get(pid)
        if not r:
            return None
        jersey = r["jersey_number"]
        return [r["full_name"], int(jersey) if jersey not in (None, "") and str(jersey).isdigit() else None, r["position"] or ""]

    tallies = defaultdict(lambda: defaultdict(lambda: defaultdict(float)))  # team -> list name -> player id -> weight
    sacks = defaultdict(lambda: defaultdict(float))  # team -> defender -> sacks
    for row in plays.iter_rows(named=True):
        off, de = team_of(row["posteam"]) if row["posteam"] else None, team_of(row["defteam"]) if row["defteam"] else None
        if off:
            if row["pass_attempt"] == 1 or row["sack"] == 1:
                if row["passer_player_id"]:
                    tallies[off]["pass"][row["passer_player_id"]] += 1
            if row["pass_attempt"] == 1 and row["receiver_player_id"]:
                tallies[off]["target"][row["receiver_player_id"]] += 1
            if row["rush_attempt"] == 1 and row["rusher_player_id"]:
                tallies[off]["rush"][row["rusher_player_id"]] += 1
            if row["kicker_player_id"] and row["play_type"] in ("field_goal", "extra_point"):
                tallies[off]["kicker"][row["kicker_player_id"]] += 1
            if row["punter_player_id"] and row["play_type"] == "punt":
                tallies[off]["punter"][row["punter_player_id"]] += 1
        if de:
            for column, share in TACKLES:
                if row[column]:
                    tallies[de]["defend"][row[column]] += share
            for column, share in SACKS:
                if row[column]:
                    sacks[de][row[column]] += share
    teams = {}
    for team, lists in tallies.items():
        entry = {}
        for role in ("pass", "rush", "target"):
            top = sorted(lists[role].items(), key=lambda kv: -kv[1])[:KEEP]
            entry[role] = [[*i, round(w, 3)] for pid, w in top if (i := info(pid)) and (role != "pass" or i[2] == "QB")]  # a trick-play passer is no quarterback
        top = sorted(lists["defend"].items(), key=lambda kv: -kv[1])[:KEEP * 2]
        entry["defend"] = [[*i, round(w, 3), round(sacks[team].get(pid, 0), 3)] for pid, w in top if (i := info(pid))]
        for role in ("kicker", "punter"):
            best = max(lists[role], key=lists[role].get) if lists[role] else None
            found = info(best) if best else None
            entry[role] = [found[0], found[1]] if found else None
        if all(entry[k] for k in entry):
            teams[team] = entry
    return {"year": year, "teams": teams}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("years", type=int, nargs="+")
    OUT.mkdir(parents=True, exist_ok=True)
    for year in parser.parse_args().years:
        data = build(year)
        (OUT / f"{year}.json").write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
        print(f"{year}: {len(data['teams'])} teams")


main()
