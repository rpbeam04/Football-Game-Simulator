"""
Build an engine team file from play-by-play: data/teams/fbs-<year>.json.
Makes no API calls. Betting lines and third-party ratings are not used.

Ratings are stored as z-scores: 0 is an average FBS team, +1 is one typical
spread better, positive is always good for the team. See docs/model.md.

Usage: python scripts/build_teams.py 2026      (run calibrate.py first)
       python scripts/build_teams.py 2026 --no-talent   -> fbs-2026-no-talent.json, ratings from plays alone
"""
import argparse
import json
import re
from pathlib import Path

import numpy as np

from discipline import fit_discipline
from fit_lineup import team_defenders
from fit_player import team_receivers
from fit_qb import team_quarterbacks
from fit import BAD_FOR_OFFENSE, LEVERAGE_SKILLS, SKILLS, fit_all
from playdata import DATA, NFL, RAW, ROOT, TEAM_PREFIX, load_games, raw
from tendencies import fit_tendencies, logit


def build(year: int, games: list, talent_weight: float = 1.0, penalty_factor: float = 1.0, leverage: bool = True,
          before_week: int | None = None, passers: bool = True, lineups: bool = True) -> list:
    """
    The arguments after `games` exist so evaluate.py can test their effect. NFL teams also list their passers (fit_qb.py),
    from the same weeks as `games` (`before_week`: only weeks before it).
    """
    league = json.loads((DATA / f"league-{year}.json").read_text(encoding="utf-8"))
    info = {t["school"]: t for t in raw(year, "teams.json")}
    penalties = {s: p * penalty_factor for s, p in league["penalty"].items()}
    teams, skills = fit_all(games, year, penalties, talent_weight, leverage)
    tendencies = fit_tendencies(games, teams, league)["effects"]
    flags = fit_discipline(games, teams, league)
    scale = league["scale"]

    def z(value, name):
        return round(float(value) / scale[name], 2) if scale[name] > 0.005 else 0.0

    # an event that is bad for the offense: fewer is good for the offense, more is good for the defense
    sign = {s: -1 if s in BAD_FOR_OFFENSE else 1 for s in SKILLS}
    quarterbacks, replacement = team_quarterbacks(year, league, before_week) if NFL and passers else ({}, {})
    receivers, receiver_replacement = team_receivers(year, league, before_week) if NFL and passers else ({}, {})
    # nflverse has who was on the field from 2016 to 2025; the fit is slow, so evaluate.py asks for it only when it tests it
    lineups = NFL and passers and lineups and (RAW / str(year) / "participation.json").exists()
    defenders, defender_replacement = team_defenders(year, league, before_week) if lineups else ({}, {})
    built = []
    for i, name in enumerate(teams):
        pass_log_odds = logit(league["rates"]["pass"]) + tendencies["passing"][i]
        built.append({
            # a franchise keeps its id when it moves or changes its name (the NFL files carry that id as "slug")
            "id": info[name]["slug"] if name in info and "slug" in info[name] else re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-"),
            "name": name,
            "abbr": info[name]["abbreviation"] if name in info else "FCS",
            "conference": info[name]["conference"] if name in info else "FCS",
            "color": (info[name]["color"] if name in info else None) or "#000000",
            "altColor": (info[name]["alternateColor"] if name in info else None) or "#FFFFFF",
            "tendencies": {
                "passRate": round(float(1 / (1 + np.exp(-pass_log_odds))), 3),
                "pace": z(tendencies["pace"][i], "pace"),
                "aggression": z(tendencies["aggression"][i], "aggression"),
            },
            "offense": {s: z(sign[s] * skills[s]["offense"][i], s) for s in SKILLS},
            "defense": {s: z(-sign[s] * skills[s]["defense"][i], s) for s in SKILLS},
            "specialTeams": {"kicking": z(tendencies["kicking"][i], "kicking"),
                             "range": z(tendencies["range"][i], "range"),
                             "punting": z(tendencies["punting"][i], "punting")},
            # fewer flags than average is positive, like every other rating
            "discipline": {side: z(-flags[side][i], "discipline") for side in ("offense", "defense")},
            "homeField": 1,
            **({"leverage": {
                "offense": {s: z(sign[s] * skills[s]["leverageOffense"][i], s) for s in LEVERAGE_SKILLS},
                "defense": {s: z(-sign[s] * skills[s]["leverageDefense"][i], s) for s in LEVERAGE_SKILLS},
            }} if leverage else {}),
            **({"quarterbacks": passers_of(quarterbacks.get(name, []), replacement)} if NFL and passers else {}),
            **({"receivers": receivers.get(name, []) + [{"id": "replacement", "name": "Backup", "position": None, "share": 0, "offense": receiver_replacement}]}
               if NFL and passers else {}),
            **({"defenders": defenders.get(name, []) + [{"id": "replacement", "name": "Backup", "position": None, "share": 0, "defense": defender_replacement}]}
               if lineups else {}),
        })
    return built


def passers_of(listed: list, replacement: dict) -> list:
    """The team's passers, then a league-average replacement (no plays, so he does not change the team's usual mix) for anyone else."""
    return listed + [{"id": "replacement", "name": "Backup", "plays": 0, "offense": replacement}]


def write(teams: list, path: Path, year: int) -> None:
    """
    The season is stored so the engine pairs the file with that season's league data.
    The combined FCS team is kept apart from the FBS list: every FCS opponent plays with its ratings.
    """
    fcs = next(t for t in teams if t["id"] == "fcs")
    lines = ",\n".join("    " + json.dumps(t, ensure_ascii=False) for t in teams if t is not fcs)
    head = f'  "league": "nfl",\n' if NFL else ""
    path.write_text(f'{{\n{head}  "season": {year},\n  "fcs": {json.dumps(fcs, ensure_ascii=False)},\n  "teams": [\n'
                    + lines + "\n  ]\n}\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("year", type=int)
    parser.add_argument("--no-talent", action="store_true", help="leave roster talent out of the ratings")
    args = parser.parse_args()

    teams = build(args.year, load_games(args.year), talent_weight=0.0 if args.no_talent else 1.0)
    path = DATA / "teams" / f"{TEAM_PREFIX}-{args.year}{'-no-talent' if args.no_talent else ''}.json"
    write(teams, path, args.year)
    print(f"Wrote {len(teams) - 1} teams -> {path.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
