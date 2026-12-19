"""
Build the player file of a season from cached CFBD files: data/players/<year>.json.
Makes no API calls. Players only give the simulation names to put on plays; they never change a result.

Each team gets weighted lists to draw from, each entry [name, jersey, position, weight...]:
  pass    passers: share of the team's pass usage
  rush    ball carriers: share of the team's rushing usage
  target  pass catchers (including backs): share of the team's pass usage
  defend  defenders: [name, jersey, position, tackles, sacks] from the season's defensive stats
  kicker, punter: [name, jersey]
Offense comes from usage.json when the season has it, else from the season's passing, rushing and receiving stats, and for teams
those stats miss (2005 has almost none) from the names in the play-by-play text ("X pass complete to Y", "X rush for").
Defense comes from defense.json; a season without it (before about 2013) draws defenders from the roster by position group,
weighted by how much of all tackles each group made in the newest season that has the stats.

Usage: python scripts/build_players.py 2026
"""
import argparse
import json
import re
from collections import defaultdict

from build_season import slug
from playdata import ROOT, raw

DEFENSE = {"DL", "DE", "DT", "NT", "EDGE", "LB", "DB", "S", "CB"}
GROUP = {"DL": "DL", "DE": "DL", "DT": "DL", "NT": "DL", "EDGE": "DL", "LB": "LB", "DB": "DB", "S": "DB", "CB": "DB"}
CARRIERS = {"QB", "RB", "FB", "WR", "TE"}


def exists(year: int, name: str) -> bool:
    return (ROOT / "data" / "raw" / "cfbd" / str(year) / name).exists()


def stat_table(year: int, name: str, stat: str) -> dict:
    """(team, player) -> value of one stat type in a season stats file."""
    return {(r["team"], r["player"]): float(r["stat"]) for r in raw(year, name) if r["statType"] == stat and r["stat"] not in ("", None)}


def tackle_shares(year: int) -> dict:
    """Share of all tackles made by each defensive position group, from the newest season with the stats."""
    for y in range(year, 2012, -1):
        if exists(y, "defense.json"):
            totals = defaultdict(float)
            for r in raw(y, "defense.json"):
                if r["statType"] == "TOT" and GROUP.get(r["position"]):
                    totals[GROUP[r["position"]]] += float(r["stat"])
            whole = sum(totals.values())
            return {g: v / whole for g, v in totals.items()}
    return {"DL": 0.3, "LB": 0.35, "DB": 0.35}


PASS = re.compile(r"^(.+?) pass (?:complete|incomplete|intercepted)")
CATCH = re.compile(r" pass (?:complete|incomplete) to (.+?)(?: for | to the |\.|,|$)")
SACK = re.compile(r"^(.+?) sacked")
RUSH = re.compile(r"^(.+?) rush ")
KICK = re.compile(r"^(.+?) (?:\d+ yard field goal|extra point)")
PUNT = re.compile(r"^(.+?) punt for")
SACKER = re.compile(r" sacked by (.+?)(?: at | for |\.|,|$)")
PLAYMAKER = re.compile(r"(?:intercepted|broken up) by (.+?)(?: at |, | for |\.|$)")


def text_players(year: int, fbs: set, position: dict) -> dict:
    """
    The players named in the plays' text, for a season whose stats and roster positions are missing:
    offense (team, name) -> [position, rushes, passes thrown, passes caught], defenders (team, name) -> [mentions, sacks], and each team's
    kicker and punter (the name that appears most). Passes count for the passer and the target. Tacklers are not named
    in these plays, so defenders are the ones credited with sacks, interceptions and pass breakups.
    """
    offense = defaultdict(lambda: ["", 0.0, 0.0, 0.0])
    defense = defaultdict(lambda: [0.0, 0.0])
    kickers, punters = defaultdict(lambda: defaultdict(int)), defaultdict(lambda: defaultdict(int))
    for file in sorted((ROOT / "data" / "raw" / "cfbd" / str(year)).glob("plays_week*.json")):
        for play in json.loads(file.read_text(encoding="utf-8")):
            team, other, text = play["offense"], play["defense"], (play["playText"] or "").strip()
            if team not in fbs:
                continue
            for pattern, slot in ((PASS, 2), (SACK, 2), (RUSH, 1), (CATCH, 3)):
                match = pattern.search(text)
                if match and (pattern is not RUSH or play["playType"] == "Rush"):
                    name = match.group(1).strip()
                    row = offense[(team, name)]
                    row[slot] += 1
                    row[0] = position.get((team, name)) or ""
            for pattern, bucket in ((KICK, kickers), (PUNT, punters)):
                match = pattern.search(text)
                if match:
                    bucket[team][match.group(1).strip()] += 1
            if other in fbs:
                for name in re.split(r" and |, ", (SACKER.search(text) or [None, ""])[1]):
                    if name:
                        defense[(other, name)][0] += 1
                        defense[(other, name)][1] += 1
                made = PLAYMAKER.search(text)
                if made:
                    defense[(other, made.group(1).strip())][0] += 1
    offense = {k: v for k, v in offense.items() if v[1] + v[2] + v[3] >= 3}  # drops misread names
    best = lambda counts: max(counts, key=counts.get) if counts else None
    return {"offense": offense, "defense": defense,
            "kicker": {t: best(c) for t, c in kickers.items()}, "punter": {t: best(c) for t, c in punters.items()}}


def build(year: int) -> dict:
    fbs = {t["school"] for t in raw(year, "teams.json")}
    roster = defaultdict(list)
    for p in raw(year, "roster.json"):
        if p["team"] in fbs and p["firstName"]:
            roster[p["team"]].append(p)
    full = lambda p: f'{p["firstName"]} {p["lastName"]}'.strip()
    jersey = {(team, full(p)): p["jersey"] for team, ps in roster.items() for p in ps}

    named = None
    # offense: (team, name) -> [position, rush, pass]; without usage, [position, rush, thrown, caught] until classified below
    offense = defaultdict(lambda: ["", 0.0, 0.0, 0.0])
    if exists(year, "usage.json"):
        for u in raw(year, "usage.json"):
            if u["team"] in fbs and u["position"] in CARRIERS:
                row = offense[(u["team"], u["name"])]
                row[0], row[1], row[2] = u["position"], u["usage"]["rush"], u["usage"]["pass"]
    else:
        for file, stat, slot in (("rushing.json", "CAR", 1), ("receiving.json", "REC", 3), ("passing.json", "ATT", 2)):
            for r in raw(year, file):
                if r["team"] in fbs and r["statType"] == stat and float(r["stat"]) > 0:
                    row = offense[(r["team"], r["player"])]
                    row[0] = row[0] or r["position"]
                    row[slot] += float(r["stat"])
        # a team counts as covered only when the stats have its passers, rushers and receivers
        has = {file: {r["team"] for r in raw(year, file) if r["statType"] == stat and float(r["stat"] or 0) > 0}
               for file, stat in (("rushing.json", "CAR"), ("receiving.json", "REC"), ("passing.json", "ATT"))}
        covered = set.intersection(*has.values())
        position = {(team, full(p)): p["position"] for team, ps in roster.items() for p in ps}
        named = text_players(year, fbs, position)
        for key, value in named["offense"].items():
            if key[0] not in covered:
                offense[key] = value
        for key in [k for k in offense if k[0] not in covered and k not in named["offense"]]:
            del offense[key]  # half a team from the stats mixed with the text would double count
    if not exists(year, "usage.json"):
        # Older seasons' positions are missing or wrong (a running back credited as QB for one trick play), so what a player
        # did decides: a passer threw more passes than he caught (ten or more, or any when he is listed QB), a catcher is a back or a receiver by his own numbers.
        for key, (position_, rush, thrown, caught) in list(offense.items()):
            if (thrown >= 10 or position_ == "QB") and thrown > caught:
                offense[key] = ["QB", rush, thrown]
            else:
                kind = position_ if position_ in CARRIERS - {"QB"} else "RB" if rush >= caught else "WR"
                offense[key] = [kind, rush, caught]
    for row in offense.values():
        if row[0] not in CARRIERS:
            row[0] = "RB" if row[1] >= row[2] else "WR"
    # defense: (team, name) -> [position, tackles, sacks]
    defense = {}
    if exists(year, "defense.json"):
        tackles, sacks = stat_table(year, "defense.json", "TOT"), stat_table(year, "defense.json", "SACKS")
        positions = {(r["team"], r["player"]): r["position"] for r in raw(year, "defense.json")}
        for key, value in tackles.items():
            if key[0] in fbs and value > 0 and GROUP.get(positions[key]):
                defense[key] = [positions[key], value, sacks.get(key, 0.0)]
    elif sum(bool(p["position"]) for ps in roster.values() for p in ps) < 0.2 * sum(len(ps) for ps in roster.values()):
        # no positions on the roster either (2005): the defenders named for sacks, interceptions and pass breakups
        for key, (mentions, sacks) in named["defense"].items():
            defense[key] = ["DEF", mentions, sacks]
    else:
        shares = tackle_shares(year)
        for team, ps in roster.items():
            groups = defaultdict(list)
            for p in ps:
                if GROUP.get(p["position"]):
                    groups[GROUP[p["position"]]].append(p)
            for g, members in groups.items():
                for p in members:
                    defense[(team, full(p))] = [p["position"], shares[g] / len(members), shares[g] / len(members) * (2 if g == "DL" else 1 if g == "LB" else 0.2)]

    if named:  # a team whose roster has no defensive positions uses the defenders named in the plays
        for (team, name), (mentions, sacks) in named["defense"].items():
            if team in fbs and not any(k[0] == team for k in defense):
                defense[(team, name)] = ["DEF", mentions, sacks]
    teams = {}
    for team in sorted(fbs):
        mine = [(k[1], v) for k, v in offense.items() if k[0] == team]
        one = lambda name: [name, jersey.get((team, name)), None]
        entry = {
            "pass": [[n, jersey.get((team, n)), v[0], round(v[2], 4)] for n, v in mine if v[0] == "QB" and v[2] > 0],
            "rush": [[n, jersey.get((team, n)), v[0], round(v[1], 4)] for n, v in mine if v[1] > 0],
            "target": [[n, jersey.get((team, n)), v[0], round(v[2], 4)] for n, v in mine if v[0] != "QB" and v[2] > 0],
            "defend": [[n, jersey.get((team, n)), v[0], round(v[1], 3), round(v[2], 3)] for (t, n), v in defense.items() if t == team],
        }
        for role, position in (("kicker", "PK"), ("punter", "P")):
            found = [p for p in roster[team] if p["position"] == position]
            entry[role] = [full(found[0]), found[0]["jersey"]] if found else None
            seen = named["kicker" if role == "kicker" else "punter"].get(team) if named else None
            if not entry[role] and seen:
                entry[role] = [seen, jersey.get((team, seen))]
        if all(entry[k] for k in ("pass", "rush", "target", "defend")):
            teams[slug(team)] = entry
    return {"year": year, "teams": teams}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("year", type=int)
    year = parser.parse_args().year
    data = build(year)
    path = ROOT / "data" / "players" / f"{year}.json"
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(f"Wrote players for {len(data['teams'])} teams -> {path.relative_to(ROOT)} ({path.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
