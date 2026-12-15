"""
How real teams manage the clock, measured by game situation: how much they throw,
when they call timeout or kneel, and how many seconds each play takes off.

A play's seconds run from its snap to the next snap or kick, so time used by
penalties and reviews (which are not simulated) is absorbed by the play before.
"""
import math
import re

from playdata import FIELD_GOAL, PUNT, scrimmage

KICKOFF = {"Kickoff", "Kickoff Return (Offense)", "Kickoff Return (Defense)", "Kickoff Return Touchdown"}
TIMEOUT = re.compile(r"Timeout (.+?), clock")

# The situation grid; must match src/engine/situation.ts
TIMES = 9  # Q1, Q2 early, Q2 last 2:00, Q2 last 0:40, Q3, Q4 10+, Q4 5-10, Q4 2-5, Q4 last 2:00
FIELD_TIMES = {2, 3}  # end of the first half: columns are field position, not score
TWO_MINUTE_TIMES = {2, 3, 8}  # first downs stop the clock briefly
FIELD_COLUMNS = [20, 40, 60, 75, 100]  # upper bounds on yards to goal
LEAD_COLUMNS = [-17, -9, -4, -1, 0, 3, 8, 16, 999]  # upper bounds on the offense's lead

LIVE = {"rush", "completion", "sack"}
SNAP = LIVE | {"incompletion", "interception"}
MIN_SAMPLE = 50
MIN_TIMES = 30
MAX_BAD_GAPS = 5  # a game with more run plays taking zero seconds has an unreliable clock


def column_count(time: int) -> int:
    return len(FIELD_COLUMNS) if time in FIELD_TIMES else len(LEAD_COLUMNS)


def situation(play: dict) -> tuple:
    period, left = play["period"], seconds_left(play)
    if period == 1:
        time = 0
    elif period == 2:
        time = 1 if left > 120 else 2 if left > 40 else 3
    elif period == 3:
        time = 4
    else:
        time = 5 if left > 600 else 6 if left > 300 else 7 if left > 120 else 8
    value = play["yardsToGoal"] if time in FIELD_TIMES else play["offenseScore"] - play["defenseScore"]
    bounds = FIELD_COLUMNS if time in FIELD_TIMES else LEAD_COLUMNS
    return time, next((i for i, upper in enumerate(bounds) if value <= upper), len(bounds) - 1)


def seconds_left(play: dict) -> int:
    return play["clock"]["minutes"] * 60 + play["clock"]["seconds"]


def kind_of(play: dict):
    kind = play["playType"]
    if play.get("penalty"):
        return "penalty"
    if kind in KICKOFF:
        return "kickoff"
    if kind in PUNT:
        return "punt"
    if kind in FIELD_GOAL:
        return "fieldGoal"
    lower = (play["playText"] or "").lower()
    if "kneel" in lower:
        return "kneel"
    if "spike" in lower and kind == "Pass Incompletion":
        return "spike"
    snap = scrimmage(play)
    return snap["action"] if snap else None


def game_events(plays: list):
    """Yields (play, kind, seconds used, team that called timeout or None, timeouts used before)."""
    events = [(i, p, kind_of(p)) for i, p in enumerate(plays)]
    events = [e for e in events if e[2] and e[1]["period"] <= 4]
    used_timeouts, half = {}, 1
    for n, (i, play, kind) in enumerate(events):
        if (play["period"] > 2) != (half > 1):
            used_timeouts, half = {}, 2
        following = events[n + 1] if n + 1 < len(events) else None
        same_period = following is not None and following[1]["period"] == play["period"]
        gap = seconds_left(play) - (seconds_left(following[1]) if same_period else 0)
        called = [m[1] for q in plays[i + 1:following[0] if following else len(plays)]
                  if q["playType"] == "Timeout" and (m := TIMEOUT.search(q["playText"] or ""))]
        # The last play of a half is often stamped 0:00 whenever it was really snapped,
        # which would make the play before it look as if it used all the time left.
        if same_period and seconds_left(following[1]) == 0:
            gap = None
        yield play, kind, gap, called[0] if called else None, dict(used_timeouts)
        for team in called:
            used_timeouts[team] = used_timeouts.get(team, 0) + 1


def quantiles(values: list, points: int = 21) -> list:
    ordered = sorted(values)
    return [ordered[round(i * (len(ordered) - 1) / (points - 1))] for i in range(points)]


def shift_to_match(expected: list, passes: int) -> float:
    """The log-odds shift that makes the usual pass rates add up to what was called."""
    low, high = -5.0, 5.0
    logits = [math.log(p / (1 - p)) for p in expected]
    for _ in range(30):
        middle = (low + high) / 2
        total = sum(1 / (1 + math.exp(-(x + middle))) for x in logits)
        low, high = (middle, high) if total < passes else (low, middle)
    return round((low + high) / 2, 3)


def clock_tables(games: list, pass_rate) -> dict:
    """`pass_rate(play)` is the usual chance of a pass on that down and distance."""
    empty = lambda: {"pass": [], "offense": [], "defense": [], "kneel": [],
                     "rush": [], "completion": [], "firstDown": []}
    cells = [[empty() for _ in range(column_count(t))] for t in range(TIMES)]
    # Stoppages are much shorter in the two-minute drill, so those are kept apart: [usual, two minutes]
    names = ("incompletion", "punt", "fieldGoal", "kickoff", "turnover", "score", "timeout", "penalty")
    stoppage = [{name: [] for name in names} for _ in range(2)]

    for game in games:
        events = list(game_events(game["plays"]))
        good_clock = sum(kind in LIVE and gap == 0 for _, kind, gap, _, _ in events) <= MAX_BAD_GAPS
        for play, kind, gap, called, used in events:
            timed = good_clock and gap is not None and 0 <= gap <= 60
            dead = stoppage[play["period"] in (2, 4) and seconds_left(play) <= 120]
            if kind in ("kickoff", "punt", "fieldGoal", "penalty"):
                if timed:
                    dead[kind].append(gap)
                continue
            if kind == "spike" or not 1 <= play["down"] <= 4:
                continue

            time, column = situation(play)
            cell = cells[time][column]
            cell["kneel"].append(kind == "kneel")
            if kind == "kneel":
                continue
            cell["pass"].append((min(max(pass_rate(play), 0.02), 0.98), kind != "rush"))

            snap = scrimmage(play)
            turnover = kind == "interception" or snap["fumbleLost"]
            converted = snap["yards"] >= play["distance"]
            if play.get("foul"):
                if timed:
                    dead["penalty"].append(gap)
            elif play["scoring"] and not turnover:
                if timed:
                    dead["score"].append(gap)
            elif turnover or (play["down"] == 4 and not converted):
                if timed:
                    dead["turnover"].append(gap)
            elif kind == "incompletion":
                if timed:
                    dead["incompletion"].append(gap)
            else:
                for side in ("offense", "defense"):
                    if used.get(play[side], 0) < 3:
                        cell[side].append(called == play[side])
                if called:
                    if timed and gap <= 40:
                        dead["timeout"].append(gap)
                elif timed and gap > 0:
                    first_down = converted and time in TWO_MINUTE_TIMES
                    cell["firstDown" if first_down else "completion" if kind == "completion" else "rush"].append(gap)

    def pooled(time, column, name, minimum):
        # Thin cells borrow from neighbouring columns, never from another time of the game.
        for reach in range(len(cells[time])):
            sample = [v for cell in cells[time][max(column - reach, 0):column + reach + 1] for v in cell[name]]
            if len(sample) >= minimum:
                break
        return sample

    def share(sample):
        return round(sum(sample) / max(len(sample), 1), 4)

    def build(time, column):
        passes = pooled(time, column, "pass", MIN_SAMPLE)
        entry = {
            "passShift": shift_to_match([e for e, _ in passes], sum(p for _, p in passes)),
            "offTimeout": share(pooled(time, column, "offense", MIN_SAMPLE)),
            "defTimeout": share(pooled(time, column, "defense", MIN_SAMPLE)),
            "kneel": share(pooled(time, column, "kneel", MIN_SAMPLE)),
            "rush": quantiles(pooled(time, column, "rush", MIN_TIMES)),
            "completion": quantiles(pooled(time, column, "completion", MIN_TIMES)),
        }
        if time in TWO_MINUTE_TIMES:
            entry["firstDown"] = quantiles(pooled(time, column, "firstDown", MIN_TIMES))
        return entry

    return {
        "situations": [[build(t, c) for c in range(column_count(t))] for t in range(TIMES)],
        "stoppage": {when: {name: quantiles(values) for name, values in sample.items()}
                     for when, sample in zip(("usual", "twoMinute"), stoppage)},
    }
