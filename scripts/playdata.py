"""Loads cached CFBD files and says what happened on each play. No API calls."""
import json
import os
import re
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# Every script reads and writes college football by default; LEAGUE=nfl switches the whole pipeline to the NFL files
# (data/raw/nfl made by nfl_fetch.py in the same shape as the CFBD files, and the model files in data/nfl/).
LEAGUE = os.environ.get("LEAGUE", "cfb")
if LEAGUE not in ("cfb", "nfl"):
    raise SystemExit('LEAGUE must be "cfb" or "nfl"')
NFL = LEAGUE == "nfl"
RAW = ROOT / "data" / "raw" / ("nfl" if NFL else "cfbd")
DATA = ROOT / "data" / ("nfl" if NFL else "")
TEAM_PREFIX = "nfl" if NFL else "fbs"
# College pass interference is a 15-yard penalty at most; in the NFL it is a spot foul.
INTERFERENCE_CAP = 99 if NFL else 15

COMPLETION = {"Pass Reception", "Passing Touchdown"}
INTERCEPTION = {"Interception", "Pass Interception Return", "Interception Return Touchdown"}
RUSH = {"Rush", "Rushing Touchdown"}
FUMBLE = {"Fumble", "Fumble Recovery (Own)", "Fumble Recovery (Opponent)", "Fumble Return Touchdown"}
FUMBLE_LOST = {"Fumble Recovery (Opponent)", "Fumble Return Touchdown"}
PUNT = {"Punt", "Punt Return", "Punt Return Touchdown"}
FIELD_GOAL = {"Field Goal Good", "Field Goal Missed", "Blocked Field Goal", "Blocked Field Goal Touchdown"}

# Gain thresholds in yards; the engine only sees the resulting yardage tables.
RUSH_GAIN, RUSH_EXPLOSIVE = 4, 12
PASS_GAIN, PASS_EXPLOSIVE = 8, 20
# Longer plays can be cut off by the goal line, so yardage is only studied from here back.
ROOM_TO_RUN = 40

# The penalties the engine simulates, and the words that name them in play text.
PENALTIES = {
    "falseStart": ("false start",),
    "offside": ("offside",),
    "holding": ("holding",),
    "interference": ("pass interference",),
    "personalFoul": ("personal foul", "unnecessary roughness", "roughing", "face mask", "facemask",
                     "targeting", "horse collar", "horsecollar", "late hit"),
}


def raw(year: int, name: str):
    return json.loads((RAW / str(year) / name).read_text(encoding="utf-8"))


def modernize(plays: list) -> None:
    """
    Older seasons (CFBD before about 2014) name play types differently: "Pass Completion", "Pass Interception",
    touchdowns and fumbles inside "Rush", "Pass Completion", "Sack", "Punt" and "Kickoff" plays. Rewrites them in place
    to the names this project reads. A fumble is lost when the next drive belongs to the defense. Does nothing to newer data.
    """
    kinds = {p["playType"] for p in plays}
    if "Pass" in kinds and not kinds & {"Pass Completion", "Pass Reception", "Pass Incompletion"}:
        # the oldest seasons (2005) call every pass "Pass": the text says how it ended
        for p in plays:
            text = (p["playText"] or "").lower()
            if p["playType"] == "Pass":
                p["playType"] = ("Sack" if "sacked" in text else "Pass Interception" if "intercept" in text else
                                 "Pass Incompletion" if "incomplete" in text else "Pass Completion")
    if not any(p["playType"] == "Pass Completion" for p in plays):
        return
    for i, p in enumerate(plays):
        kind, text = p["playType"], (p["playText"] or "")
        touchdown = bool(p.get("scoring")) and "touchdown" in text.lower()
        fumbled = "fumbled" in text.lower() and kind in ("Rush", "Pass Completion", "Sack")
        if fumbled:
            after = next((q for q in plays[i + 1:] if q["playType"] not in ("Timeout", "Penalty")), None)
            lost = bool(after) and after["driveNumber"] != p["driveNumber"] and after["offense"] == p["defense"]
            p["playType"] = ("Fumble Return Touchdown" if touchdown else
                             "Fumble Recovery (Opponent)" if lost else "Fumble Recovery (Own)")
        elif kind == "Pass Completion":
            p["playType"] = "Passing Touchdown" if touchdown else "Pass Reception"
        elif kind == "Rush":
            p["playType"] = "Rushing Touchdown" if touchdown else "Rush"
        elif kind == "Pass Interception":
            p["playType"] = "Interception Return Touchdown" if touchdown else "Interception"
        elif kind == "Punt" and touchdown and "returned" in text.lower():
            p["playType"] = "Punt Return Touchdown"
        elif kind == "Kickoff" and touchdown:
            p["playType"] = "Kickoff Return Touchdown"


def load_games(year: int) -> list:
    """Every game with play-by-play, each with its week, site and ordered plays."""
    info = {}
    for kind in ("regular", "postseason"):
        for game in raw(year, f"games_{kind}.json"):
            week = game["week"] if kind == "regular" else 100 + game["week"]
            info[game["id"]] = {"week": week, "neutral": bool(game.get("neutralSite"))}

    plays = defaultdict(list)
    for file in sorted((RAW / str(year)).glob("plays_week*.json")):
        for play in json.loads(file.read_text(encoding="utf-8")):
            plays[play["gameId"]].append(play)
    if not plays:
        raise SystemExit("No play-by-play cached. Run cfbd_fetch.py with --weeks first.")

    games = [
        {"id": game_id, **info[game_id],
         "plays": sorted(game_plays, key=lambda p: (p["driveNumber"] or 0, p["playNumber"] or 0))}
        for game_id, game_plays in plays.items() if game_id in info
    ]
    for game in games:
        modernize(game["plays"])
        mark_penalties(game["plays"])
    return games


def accepted_penalty(text: str):
    """Which of our penalties was enforced, with the words describing it; or (None, None)."""
    for part in text.lower().split("penalty")[1:]:
        if "declined" not in part and "offset" not in part:
            for name, words in PENALTIES.items():
                if any(word in part for word in words):
                    return name, part
    return None, None


def own_yards(play: dict, text: str):
    """
    Yards gained by the play itself. In the "X Penalty, ..." style of text,
    CFBD's yardsGained also counts the penalty yards, so read them from the text.
    """
    if play["playType"] != "Penalty" and "penalty," in text:
        found = re.search(r"for (no gain|(a loss of )?(\d+) y)", text.split("penalty,")[0])
        if found:
            return 0 if found[1] == "no gain" else -int(found[3]) if found[2] else int(found[3])
    return play["yardsGained"]


def mark_penalties(plays: list) -> None:
    """
    Adds play["penalty"] = {name, onDefense, yards} where one of our penalties took
    the place of a play, and play["foul"] = {onDefense} where a personal foul was
    added to a play that stands. Who it was on comes from where the next snap was
    spotted, because the text does not always say.
    """
    for i, play in enumerate(plays):
        text = (play["playText"] or "").lower()
        if "penalty" not in text or play["playType"].startswith(("Kickoff", "Punt", "Field Goal")) \
                or "kickoff" in text or "punt" in text:
            continue
        play["yardsGained"] = own_yards(play, text)
        name, part = accepted_penalty(text)
        if not name:
            continue
        tacked_on = name == "personalFoul" and play["playType"] != "Penalty"
        after = next((q for q in plays[i + 1:] if q["offense"] == play["offense"] and 1 <= q["down"] <= 4
                      and q["playType"] != "Timeout" and (q["period"] > 2) == (play["period"] > 2)), None)
        if tacked_on:
            if after and after["driveNumber"] == play["driveNumber"]:
                spot = play["yardsToGoal"] - play["yardsGained"]
                play["foul"] = {"onDefense": after["yardsToGoal"] < spot}
            continue
        moved = after["yardsToGoal"] - play["yardsToGoal"] if after else None

        if name == "falseStart":
            on_defense = False
        elif name == "offside":
            on_defense = True
        elif name == "holding":
            # defensive holding is a different penalty, not simulated
            if "defensive" in part or ("offensive" not in part and after and after["down"] == 1 and moved < 0):
                continue
            on_defense = False
        else:
            on_defense = "defensive" in part or ("offensive" not in part and (moved is None or moved < 0))
        play["penalty"] = {"name": name, "onDefense": on_defense,
                           "yards": -moved if on_defense and moved is not None and moved < 0 else None}


def scrimmage(play: dict):
    """
    What a run or pass snap turned into, or None for anything else (kicks,
    penalties, kneels, spikes).
    """
    kind, text = play["playType"], (play["playText"] or "")
    lower = text.lower()
    if play.get("penalty"):
        return None
    if "kneel" in lower or "spike" in lower or "team rush" in lower or "team run" in lower:
        return None
    if kind in FUMBLE:
        action = "sack" if "sacked" in lower else "completion" if "pass complete" in lower else "rush"
    elif kind in RUSH:
        action = "rush"
    elif kind in COMPLETION:
        action = "completion"
    elif kind in INTERCEPTION:
        action = "interception"
    elif kind == "Pass Incompletion":
        action = "incompletion"
    elif kind == "Sack":
        action = "sack"
    else:
        return None
    return {"action": action, "fumbleLost": kind in FUMBLE_LOST, "yards": play["yardsGained"]}


# CFBD play text comes in two styles, e.g. "punt 44 yards ... return 8 yards"
# and "punt for 44 yds ... returns for 8 yds". The parsers below read both.

def misspotted_punt(play: dict) -> bool:
    """Some punt records carry a yard line at or near the goal being attacked; nobody punts from there."""
    return play["playType"] in PUNT and play["yardsToGoal"] < 25


def punt_net(play: dict):
    """Net punt yards, or None if the text does not say."""
    text = (play["playText"] or "").lower()
    gross = re.search(r"punts? (?:for )?(-?\d+) y", text)
    if not gross:
        return None
    returned = re.search(r"returns? (?:for )?(-?\d+) y", text)
    return int(gross[1]) - (int(returned[1]) if returned else 0) - (20 if "touchback" in text else 0)


def extra_point(play: dict):
    """True or False for a kicked try described on a touchdown play, else None."""
    text = (play["playText"] or "").lower()
    if re.search(r"kick attempt failed|(pat|kick) (failed|missed|blocked)", text):
        return False
    if "kick attempt good" in text or (play["scoring"] and re.search(r" kick\)", text)):
        return True
    return None


def skill_events(play: dict, snap: dict):
    """
    The yes/no questions this snap answers, as (skill, happened). These are the
    same questions, in the same order, that the engine asks in outcomes.ts.
    """
    action, yards, has_room = snap["action"], snap["yards"], play["yardsToGoal"] >= ROOM_TO_RUN
    if action == "rush":
        if has_room:
            yield "rushExplosive", yards >= RUSH_EXPLOSIVE
            if yards < RUSH_EXPLOSIVE:
                yield "rushGain", yards >= RUSH_GAIN
    else:
        yield "sack", action == "sack"
        if action != "sack":
            yield "interception", action == "interception"
        if action in ("completion", "incompletion"):
            yield "completion", action == "completion"
        if action == "completion" and has_room:
            yield "passExplosive", yards >= PASS_EXPLOSIVE
            if yards < PASS_EXPLOSIVE:
                yield "passGain", yards >= PASS_GAIN
    if action in ("rush", "completion", "sack"):
        yield "fumble", snap["fumbleLost"]
