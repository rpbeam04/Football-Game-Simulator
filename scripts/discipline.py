"""
How often each team draws a flag, as the offense and as the defense.

Every chance for a penalty is compared with the league rate for that chance
(from calibrate.py, separately for home and road offenses), and each team's
log-odds difference is fitted with a ridge penalty so a team needs evidence to
leave average. The penalty is the one whose effects best predict later weeks.
The chances follow penalty_rates() in calibrate.py.
"""
import numpy as np
from scipy import sparse

from fit import FCS, choose_penalty, logistic_ridge
from playdata import FIELD_GOAL, PUNT, scrimmage

CAPITAL = {"interference": "Interference", "personalFoul": "PersonalFoul"}


def flag_name(flag: dict):
    name = flag["name"]
    if name in CAPITAL:
        return ("defensive" if flag["onDefense"] else "offensive") + CAPITAL[name]
    return name


def chances(play: dict):
    """(who commits it, which penalty, rate group, did it happen) for each chance on this play."""
    if not 1 <= play["down"] <= 4:
        return
    flag, snap = play.get("penalty"), scrimmage(play)
    if not (flag or snap or play["playType"] in PUNT | FIELD_GOAL):
        return
    name = flag_name(flag) if flag else None
    standing = bool(snap) and not flag
    dropback = standing and snap["action"] != "rush"
    snapped = standing or name in ("holding", "defensiveInterference", "offensiveInterference",
                                   "defensivePersonalFoul", "offensivePersonalFoul")
    passing = dropback or name in ("defensiveInterference", "offensiveInterference")

    yield "offense", "falseStart", "rates", name == "falseStart"
    yield "defense", "offside", "rates", name == "offside"
    if snapped:
        yield "offense", "holding", "rates", name == "holding"
        for side in ("offense", "defense"):
            full = ("offensive" if side == "offense" else "defensive") + "PersonalFoul"
            yield side, full, "rates", name == full
    if passing:
        for side, full in (("offense", "offensiveInterference"), ("defense", "defensiveInterference")):
            yield side, full, "rates", name == full
    if standing:
        foul = play.get("foul")
        yield "offense", "offensivePersonalFoul", "afterPlay", bool(foul) and not foul["onDefense"]
        yield "defense", "defensivePersonalFoul", "afterPlay", bool(foul) and foul["onDefense"]


def fit_discipline(games: list, teams: list, league: dict) -> dict:
    """Log-odds of drawing more flags than average, per team: {"offense": array, "defense": array}."""
    index = {t: i for i, t in enumerate(teams)}
    fcs = index[FCS]
    rows = {"offense": [], "defense": []}
    for game in games:
        for play in game["plays"]:
            side = 0 if play["offense"] == play["home"] else 1
            for who, name, table, happened in chances(play):
                pair = league["penalties"][table][name]
                expected = (pair[0] + pair[1]) / 2 if game["neutral"] else pair[side]
                team = play["offense" if who == "offense" else "defense"]
                rows[who].append((index.get(team, fcs), expected, happened, game["week"]))

    effects = {}
    for who, data in rows.items():
        team, expected, happened, week = (np.array(column) for column in zip(*data))
        n = len(team)
        x = sparse.csr_matrix((np.ones(n), (np.arange(n), team.astype(int))), shape=(n, len(teams)))
        offset = np.log(expected / (1 - expected))
        y = happened.astype(float)
        penalty = choose_penalty(x, y, week, offset, free=0)
        print(f"  {who} penalties: ridge penalty {penalty}")
        effects[who] = logistic_ridge(x, y, penalty, free=0, offset=offset)
    return effects
