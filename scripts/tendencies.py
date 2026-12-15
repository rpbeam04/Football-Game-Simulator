"""
How each team differs in choices and kicking: pass rate, pace, fourth-down
aggression, field goals and punts. Every value is measured against the league
table for the same situation, and shrunk toward average when evidence is thin.
"""
import numpy as np
from scipy import sparse

from fit import logistic_ridge, shrink
from playdata import FIELD_GOAL, PUNT, RUSH, misspotted_punt, punt_net, scrimmage

# Upper bounds; must match src/engine/playcall.ts
DISTANCE_BUCKETS = [1, 3, 6, 10, 99]
FIELD_ZONES = [5, 20, 30, 37, 45, 55, 70, 100]

CHOICE_PENALTY = 10  # pass rate, fourth down, kicking: how much evidence it takes to leave average
# Few fourth downs are close calls on distance, so range needs a looser hold. Chosen
# by which value best predicts later weeks' kick-or-punt choices (2025 and 2026).
RANGE_PENALTY = 1


def bucket(value, bounds):
    return next(i for i, upper in enumerate(bounds) if value <= upper)


def logit(p):
    p = np.clip(p, 0.001, 0.999)
    return np.log(p / (1 - p))


def kick_curve(curve: list, distance: float) -> float:
    return float(1 / (1 + np.exp(-(curve[0] + curve[1] * distance))))


def team_effects(rows: list, teams: int, penalty: float = CHOICE_PENALTY) -> np.ndarray:
    """rows of (team, expected probability, happened) -> each team's log-odds difference."""
    team, expected, happened = (np.array(column) for column in zip(*rows))
    x = sparse.csr_matrix((np.ones(len(team)), (np.arange(len(team)), team.astype(int))), shape=(len(team), teams))
    return logistic_ridge(x, happened.astype(float), penalty, free=0, offset=logit(expected.astype(float)))


def fit_tendencies(games: list, teams: list, league: dict) -> dict:
    index = {t: i for i, t in enumerate(teams)}
    passes, fourth, kicks, choices = [], [], [], []
    punts, pace = {}, {}

    for game in games:
        plays = game["plays"]
        for i, p in enumerate(plays):
            if p["offense"] not in index:
                continue
            team, kind = index[p["offense"]], p["playType"]
            down, snap = p["down"], scrimmage(p)
            close = abs(p["offenseScore"] - p["defenseScore"]) <= 16 and p["period"] <= 3

            if snap and close and 1 <= down <= 4:
                expected = league["passByDownAndDistance"][down - 1][bucket(p["distance"], DISTANCE_BUCKETS)]
                passes.append((team, expected, snap["action"] != "rush"))
            if down == 4 and p["period"] <= 3 and (snap or kind in PUNT | FIELD_GOAL) and not misspotted_punt(p):
                zone, far = bucket(p["yardsToGoal"], FIELD_ZONES), bucket(p["distance"], DISTANCE_BUCKETS)
                fourth.append((team, league["goOnFourth"][zone][far], bool(snap)))
                if not snap:
                    choices.append((team, p["yardsToGoal"] + 17, kind in FIELD_GOAL))
            if kind in FIELD_GOAL:
                kicks.append((team, p["yardsToGoal"] + 17, kind == "Field Goal Good"))
            if kind in PUNT and p["yardsToGoal"] >= 60:
                net = punt_net(p)
                if net is not None:
                    punts.setdefault(team, []).append(net)
            if kind in RUSH and close and i + 1 < len(plays) and plays[i + 1]["period"] == p["period"]:
                delta = (p["clock"]["minutes"] - plays[i + 1]["clock"]["minutes"]) * 60 \
                    + p["clock"]["seconds"] - plays[i + 1]["clock"]["seconds"]
                if 10 <= delta <= 45:
                    pace.setdefault(team, []).append(delta)

    n = len(teams)
    curves = league["kicking"]
    # Range: how many yards further (or shorter) than usual a team is willing to kick.
    attempt = [(team, kick_curve(curves["attempt"], d), kicked) for team, d, kicked in choices]
    reach = team_effects(attempt, n, RANGE_PENALTY) / -curves["attempt"][1]
    # Quality: makes and misses, measured after allowing for that range.
    made = [(team, kick_curve(curves["make"], d - reach[team]), good) for team, d, good in kicks]
    effects = {
        "range": reach,
        "passing": team_effects(passes, n),
        "aggression": team_effects(fourth, n),
        "kicking": team_effects(made, n),
    }
    for name, samples, sign in (("punting", punts, 1), ("pace", pace, -1)):  # fewer seconds = faster
        shrunk = shrink(samples)
        effects[name] = sign * np.array([shrunk.get(i, 0.0) for i in range(n)])

    scale = {name: round(float(effects[name][:-1].std()), 4) for name in ("aggression", "kicking", "range", "punting", "pace")}
    return {"effects": effects, "scale": scale}
