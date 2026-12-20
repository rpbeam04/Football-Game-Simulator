"""
Fits the NFL's late-game decisions and writes data/nfl/lategame.json (NFL only; college keeps the hand-written rules):

  fourth     going for it and kicking rather than punting on fourth down, by the offense's lead and the time left in the fourth
             quarter and overtime (what the first three quarters do is in context.json)
  twoPoint   how often a team goes for two after a touchdown, by its lead before the try and the part of the game
  kneel      how often a team that is ahead in the fourth quarter kneels when the clock arithmetic alone (playcall.ts) would not
             yet have it do so: the game is out of reach, so it sits on the ball early
  walkOff    in overtime, how often a team that is tied (or down by less than a field goal) kicks on first to third down once a made
             field goal would end the game, by the down and the distance to the goal
  onside     how often a trailing team tries an onside kick after it scores, by its deficit and the time left in the fourth
             quarter, how often it works, and where the ball is spotted

Usage: LEAGUE=nfl python scripts/lategame_fit.py [years...]     (default: every cached season with play-by-play since 2012)
"""
import json
import sys

import numpy as np
from scipy import sparse

from context_fit import DISTANCE_BUCKETS, DISTANCES, FIELD_ZONES, GO_PLAYS, LEADS, REFERENCE, bucket, lead_columns  # noqa: F401
from fit import logistic_ridge
from playdata import DATA, FIELD_GOAL, NFL, PUNT, RAW, ROOT, load_games, scrimmage

TIMES = [40, 120, 300, 600, 900]  # fourth quarter seconds left, inclusive upper bounds; overtime is one more row
OVERTIME = len(TIMES)
DEFICITS = [3, 8, 16, 99]  # an onside kick's team trails by this much, inclusive upper bounds
ONSIDE_TIMES = [120, 300, 600, 900]
USUAL_FLOOR = 0.005  # the usual chance of going for it is never read below this (src/engine/lategame.ts)
CELL_PENALTY = 2.0  # a cell with few plays stays near the usual rate; one that is always or never "go" still gets a large shift
KNEEL_TIMES = [40, 120, 300]  # seconds left in the fourth quarter; later than this nobody kneels early
KNEEL_LEADS = [3, 8, 16, 99]
QUANTILES = 21
WALKOFF_YARDS = [25, 35, 45]  # yards to the goal line, inclusive upper bounds; farther than this nobody kicks early


def logit(p):
    return np.log(p / (1 - p))


def time_row(period, clock):
    return OVERTIME if period > 4 else bucket(clock, TIMES)


def seconds(play):
    return play["clock"]["minutes"] * 60 + play["clock"]["seconds"]


def lead_before(plays, i):
    """The offense's lead going into play i, from the score after the play before."""
    p = plays[i]
    for q in reversed(plays[:i]):
        if q["offense"] and q["offenseScore"] is not None:
            return (q["offenseScore"] - q["defenseScore"]) * (1 if q["offense"] == p["offense"] else -1)
    return 0


def cells(time, lead):
    """One column per (time row, lead bucket)."""
    x = np.zeros((len(time), (OVERTIME + 1) * len(LEADS)))
    x[np.arange(len(time)), time * len(LEADS) + lead] = 1
    return x


def fourth_downs(years):
    rows = []
    for year in years:
        for game in load_games(year):
            plays = game["plays"]
            for i, play in enumerate(plays):
                if play["down"] != 4 or play["period"] < 4 or play.get("penalty") or play["offenseScore"] is None:
                    continue
                kind = play["playType"]
                action = "go" if kind in GO_PLAYS and scrimmage(play) else "punt" if kind in PUNT else "kick" if kind in FIELD_GOAL else None
                if action:
                    rows.append((action, bucket(lead_before(plays, i), LEADS), time_row(play["period"], seconds(play)),
                                 bucket(play["distance"], DISTANCE_BUCKETS), bucket(play["yardsToGoal"], FIELD_ZONES),
                                 play["yardsToGoal"], bucket(play["distance"], DISTANCES)))
    return rows


def cell_shifts(happened, offset, cell):
    """For each cell, the shift to the log-odds `offset` that best fits what happened there, pulled toward 0 by CELL_PENALTY.
    Cells are independent, so each is a one-dimensional search (a plain Newton step would run away where a cell is all one way)."""
    shifts = np.zeros((OVERTIME + 1) * len(LEADS))
    for c in np.unique(cell):
        y, o = happened[cell == c], offset[cell == c]
        low, high = -14.0, 14.0
        for _ in range(60):
            mid = (low + high) / 2
            gradient = np.sum(y - 1 / (1 + np.exp(-(o + mid)))) - CELL_PENALTY * mid
            low, high = (mid, high) if gradient > 0 else (low, mid)
        shifts[c] = (low + high) / 2
    return shifts


def fit_fourth(years, league):
    rows = fourth_downs(years)
    action = np.array([r[0] for r in rows])
    lead, time = np.array([r[1] for r in rows]), np.array([r[2] for r in rows])
    zone, near = np.array([r[4] for r in rows]), np.array([r[3] for r in rows])
    ytg, shown = np.array([r[5] for r in rows]), np.array([r[6] for r in rows])
    width = len(LEADS)

    go = (action == "go").astype(float)
    usual = np.clip([league["goOnFourth"][z][d] for z, d in zip(zone, near)], USUAL_FLOOR, 1 - USUAL_FLOOR)
    go_cells = cell_shifts(go, logit(usual), time * width + lead)
    print(f"  go for it: {len(go)} late fourth downs, {100 * go.mean():.1f}% went")

    kicking = (action != "go") & (ytg + 17 <= league["kicking"]["longest"])
    a, b = league["kicking"]["attempt"]
    offset = a + b * (ytg[kicking] + 17)
    columns = np.zeros((kicking.sum(), len(DISTANCES)))
    columns[np.arange(kicking.sum()), shown[kicking]] = 1
    columns[:, REFERENCE[1]] = 0
    kicked = (action[kicking] == "kick").astype(float)
    base = logistic_ridge(sparse.csr_matrix(np.hstack([np.ones((kicking.sum(), 1)), columns])), kicked, 5.0, free=1, offset=offset)
    kick_cells = cell_shifts(kicked, offset + base[0] + columns @ base[1:], (time * width + lead)[kicking])
    print(f"  kick or punt: {kicking.sum()} choices, {100 * kicked.mean():.1f}% kicked")

    def table(values):
        return [[round(float(np.clip(values[t * width + l], -12, 12)), 3) for l in range(width)] for t in range(OVERTIME + 1)]
    return {"leads": LEADS, "times": TIMES,
            "go": {"cells": table(go_cells)},
            "kick": {"level": round(float(base[0]), 4), "distance": [round(float(v), 4) for v in base[1:]], "cells": table(kick_cells)}}


def clock_decided(play):
    """The arithmetic of playcall.ts canRunOutClock on a real snap: the team ahead can run out the clock by kneeling."""
    if play["down"] == 4 or play["down"] < 1:
        return False
    snaps = 4 - play["down"]
    stopped = min(play["defenseTimeouts"], snaps)
    return seconds(play) <= 40 * (snaps - stopped) + 2 * stopped


def fit_kneel(years):
    counts = np.zeros((len(KNEEL_TIMES), len(KNEEL_LEADS), 2))
    for year in years:
        for game in load_games(year):
            plays = game["plays"]
            for i, p in enumerate(plays):
                if p["period"] != 4 or not p["offense"] or not 1 <= p["down"] <= 4 or seconds(p) > KNEEL_TIMES[-1]:
                    continue
                if p["playType"] in ("Timeout", "Penalty", "Kickoff", "Punt") or "Field Goal" in p["playType"]:
                    continue
                lead = lead_before(plays, i)
                if lead < 1 or clock_decided(p):
                    continue
                at = (bucket(seconds(p), KNEEL_TIMES), bucket(lead, KNEEL_LEADS))
                counts[at][0] += p["playText"] == "kneel"
                counts[at][1] += 1
    rate = counts[:, :, 0] / np.maximum(counts[:, :, 1], 1)
    print(f"  kneel: {int(counts[:, :, 0].sum())} early kneels in {int(counts[:, :, 1].sum())} snaps of a team ahead")
    return {"times": KNEEL_TIMES, "leads": KNEEL_LEADS, "rate": [[round(float(v), 3) for v in row] for row in rate]}


def fit_two_point(years):
    """P(go for two) by (phase, lead after the touchdown), each cell pulled toward the rate for that lead in all phases."""
    counts = np.zeros((3, 33, 2))  # phase, lead + 16, [two-point tries, tries]
    for year in years:
        for game in load_games(year):
            plays = game["plays"]
            for i, p in enumerate(plays):
                if p["playType"] not in ("Extra Point", "Two Point Attempt"):
                    continue
                td = next((q for q in reversed(plays[:i]) if q["scoring"] and q["playType"] not in ("Extra Point", "Two Point Attempt")), None)
                if not td:
                    continue
                lead = (td["offenseScore"] - td["defenseScore"]) * (1 if td["offense"] == p["offense"] else -1)
                phase = 0 if p["period"] < 4 else 1 if p["period"] == 4 and seconds(p) > 300 else 2
                at = max(-16, min(16, lead)) + 16
                counts[phase, at, 0] += p["playType"] == "Two Point Attempt"
                counts[phase, at, 1] += 1
    pooled = (counts[:, :, 0].sum(0) + 0.05) / (counts[:, :, 1].sum(0) + 1)
    rates = (counts[:, :, 0] + 3 * pooled) / (counts[:, :, 1] + 3)
    print(f"  two-point: {int(counts[:, :, 1].sum())} tries, {100 * counts[:, :, 0].sum() / counts[:, :, 1].sum():.1f}% for two")
    return {"minLead": -16, "phases": ["first three quarters", "fourth quarter, over 5:00 left", "last 5:00 and overtime"],
            "rates": [[round(float(v), 3) for v in row] for row in rates]}


def overtime_ending(year, week):
    """How a score ends overtime that season (data/rules.json): the playoffs are the weeks from 100."""
    section = "playoff" if week >= 100 else "regular"
    ending = None
    for era in json.loads((DATA / "rules.json").read_text(encoding="utf-8"))["eras"]:
        if era["from"] <= year and section in era:
            ending = era[section]["overtime"]["ending"]
    return ending


def fit_walk_off(years):
    """Early-down field goals in overtime when a made kick ends the game: real teams in range kneel and kick instead of risking
    a turnover or a sack on the way to fourth down. A kick decides when it puts the team ahead and either overtime is sudden death
    or both teams have already had the ball."""
    counts = np.zeros((3, len(WALKOFF_YARDS), 2))
    for year in years:
        for game in load_games(year):
            plays, ending, seen = game["plays"], None, set()
            for i, p in enumerate(plays):
                if p["period"] != 5 or not p["offense"] or not 1 <= p["down"] <= 4 or p["playType"] in ("Timeout", "Penalty", "Kickoff", "End Period"):
                    continue
                ending = ending or overtime_ending(year, game["week"])
                earlier = len(seen - {p["driveNumber"]})
                seen.add(p["driveNumber"])
                lead = lead_before(plays, i)
                if p["down"] == 4 or p["yardsToGoal"] > WALKOFF_YARDS[-1] or not -3 < lead <= 0 or not (ending == "suddenDeath" or earlier >= 1):
                    continue
                at = (p["down"] - 1, bucket(p["yardsToGoal"], WALKOFF_YARDS))
                counts[at][0] += "Field Goal" in p["playType"]
                counts[at][1] += 1
    rate = counts[:, :, 0] / np.maximum(counts[:, :, 1], 1)
    print(f"  walk-off kicks: {int(counts[:, :, 0].sum())} early-down kicks in {int(counts[:, :, 1].sum())} snaps in range")
    return {"yards": WALKOFF_YARDS, "rate": [[round(float(v), 3) for v in row] for row in rate]}


def fit_onside(years):
    attempts = np.zeros((len(ONSIDE_TIMES), len(DEFICITS), 2))
    kept = {True: [], False: []}  # the kicking team got the ball back?; where the next offense started (its yards to goal)
    for year in years:
        for game in load_games(year):
            plays = game["plays"]
            for i, p in enumerate(plays):
                # the kickoff's "offense" is the receiving team, so its lead is the kicking team's deficit
                if p["playText"] != "kickoff" or p["period"] != 4 or seconds(p) >= 899:
                    continue
                deficit = lead_before(plays, i)
                if deficit < 1:
                    continue
                at = (bucket(seconds(p), ONSIDE_TIMES), bucket(deficit, DEFICITS))
                attempts[at][0] += bool(p.get("onside"))
                attempts[at][1] += 1
                if p.get("onside") and year >= 2018:
                    nxt = next((q for q in plays[i + 1:] if q["offense"] and q["down"] >= 1), None)
                    if nxt:
                        got = nxt["offense"] != p["offense"]
                        kept[got].append(nxt["yardsToGoal"])
    rate = attempts[:, :, 0] / np.maximum(attempts[:, :, 1], 1)
    recovered = len(kept[True]) / (len(kept[True]) + len(kept[False]))
    levels = np.linspace(0, 1, QUANTILES)
    print(f"  onside: {int(attempts[:, :, 0].sum())} tries in {int(attempts[:, :, 1].sum())} late kickoffs while trailing, "
          f"recovered {100 * recovered:.1f}% since 2018")
    return {"times": ONSIDE_TIMES, "deficits": DEFICITS, "attempt": [[round(float(v), 3) for v in row] for row in rate],
            "recover": round(recovered, 3),
            # yards to goal of the offense that gets the ball: the kicking team after a recovery, the receiving team otherwise
            "startRecovered": [int(v) for v in np.quantile(kept[True], levels)],
            "startFailed": [int(v) for v in np.quantile(kept[False], levels)]}


def main():
    years = [int(y) for y in sys.argv[1:]] or [y for y in range(2012, 2030) if list((RAW / str(y)).glob("plays_week*.json"))]
    if not NFL:
        raise SystemExit("These are NFL rules: run with LEAGUE=nfl")
    league = json.loads((DATA / f"league-{years[-1]}.json").read_text(encoding="utf-8"))
    print(f"Pooling plays from {years}...")
    out = {"source": {"years": years}, "fourth": fit_fourth(years, league), "twoPoint": fit_two_point(years), "kneel": fit_kneel(years), "walkOff": fit_walk_off(years), "onside": fit_onside(years)}
    (DATA / "lategame.json").write_text(json.dumps(out, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"Wrote {(DATA / 'lategame.json').relative_to(ROOT)}")


if __name__ == "__main__":
    main()
