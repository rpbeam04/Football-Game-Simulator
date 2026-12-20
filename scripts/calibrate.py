"""
Turn cached CFBD play-by-play into data/league-<year>.json: what an average FBS game
looks like, how much teams differ, and what home field is worth.

Run it after downloading new play-by-play, then rebuild the team file. No API calls.

Usage: python scripts/calibrate.py 2026
"""
import argparse
import json
import statistics
from collections import defaultdict

import numpy as np
from scipy import sparse

from clock_tables import clock_tables
from discipline import fit_discipline
from fit import BAD_FOR_OFFENSE, SKILLS, fit_all, logistic_ridge
from playdata import (COMPLETION, FIELD_GOAL, PASS_EXPLOSIVE, PASS_GAIN, PUNT, ROOM_TO_RUN, ROOT, RUSH,
                      RUSH_EXPLOSIVE, RUSH_GAIN, DATA, INTERFERENCE_CAP, extra_point, load_games, misspotted_punt,
                      punt_net as net_punt, raw, scrimmage)
from tendencies import DISTANCE_BUCKETS, FIELD_ZONES, bucket, fit_tendencies

SNAPS = COMPLETION | RUSH | {"Pass Incompletion", "Sack", "Interception", "Pass Interception Return",
                             "Interception Return Touchdown", "Fumble Recovery (Opponent)"}


def quantiles(values, trim=0.0, points=401):
    """
    Evenly spaced quantiles; the engine samples these to reproduce the real distribution.
    `trim` drops that share from each end, for columns with stray records.
    """
    ordered = sorted(values)
    cut = int(len(ordered) * trim)
    ordered = ordered[cut:len(ordered) - cut]
    return [ordered[round(i * (len(ordered) - 1) / (points - 1))] for i in range(points)]


def rate(numerator, denominator):
    return round(numerator / denominator, 4)


def next_snap(plays, index):
    return next((p for p in plays[index + 1:] if p["playType"] in SNAPS), None)


def distance_curve(rows) -> list:
    """rows of (kick distance, happened) -> [a, b] with log-odds = a + b * distance."""
    distance, happened = (np.array(column, float) for column in zip(*rows))
    x = sparse.csr_matrix(np.column_stack([np.ones(len(distance)), distance - 40]))
    at_forty, per_yard = logistic_ridge(x, happened, 0, free=2)
    return [round(float(at_forty - 40 * per_yard), 4), round(float(per_yard), 4)]


def league_tables(games):
    count = defaultdict(int)
    yards = defaultdict(list)
    punt_net, kickoff_start, turnover_shift, final_points = [], [], [], []
    pass_calls = [[[0, 0] for _ in DISTANCE_BUCKETS] for _ in range(4)]
    fourth = [[{"go": 0, "fg": 0, "punt": 0} for _ in DISTANCE_BUCKETS] for _ in FIELD_ZONES]
    kicks, choices = [], []  # field goal tries; fourth downs that were not gone for
    side_counts = [defaultdict(int), defaultdict(int)]
    interference_yards = []

    for game in games:
        plays = game["plays"]
        points = defaultdict(int)
        for i, p in enumerate(plays):
            kind = p["playType"]
            points[p["offense"]] = max(points[p["offense"]], p["offenseScore"])
            points[p["defense"]] = max(points[p["defense"]], p["defenseScore"])
            down, distance, to_goal = p["down"], p["distance"], p["yardsToGoal"]
            snap = scrimmage(p)

            home_offense = p["offense"] == p["home"]
            # how often things happen, separately with the home and the road team on offense
            if not game["neutral"] and 1 <= down <= 4:
                side = side_counts[0 if home_offense else 1]
                flag = p.get("penalty")
                if flag:
                    name = flag["name"]
                    if name in ("interference", "personalFoul"):
                        name = ("defensive" if flag["onDefense"] else "offensive") + name[0].upper() + name[1:]
                    side[name] += 1
                elif snap:
                    side["runs" if snap["action"] == "rush" else "dropbacks"] += 1
                    if p.get("foul"):
                        side["foulOnDefense" if p["foul"]["onDefense"] else "foulOnOffense"] += 1
                elif kind in PUNT | FIELD_GOAL:
                    side["kicks"] += 1
            flag = p.get("penalty")
            if flag and flag["name"] == "interference" and flag["yards"]:
                interference_yards.append(min(flag["yards"], INTERFERENCE_CAP))

            if snap:
                action, gain = snap["action"], snap["yards"]
                count[action] += 1
                count["fumbles_lost"] += snap["fumbleLost"]
                count["fumble_tds"] += kind == "Fumble Return Touchdown"
                count["pick_sixes"] += kind == "Interception Return Touchdown"
                if action in ("rush", "completion"):
                    count[f"{action}_yards"] += gain
                    if to_goal >= ROOM_TO_RUN:
                        big, good = (RUSH_EXPLOSIVE, RUSH_GAIN) if action == "rush" else (PASS_EXPLOSIVE, PASS_GAIN)
                        size = "Explosive" if gain >= big else "Gain" if gain >= good else "Short"
                        yards[("rush" if action == "rush" else "pass") + size].append(gain)
                if action == "sack":
                    yards["sack"].append(gain)
                if 1 <= down <= 4:
                    cell = pass_calls[down - 1][bucket(distance, DISTANCE_BUCKETS)]
                    cell[0] += action != "rush"
                    cell[1] += 1

            # Late-game desperation is handled by rules in the engine, so learn from quarters 1-3.
            if down == 4 and p["period"] <= 3 and (snap or kind in PUNT | FIELD_GOAL) and not misspotted_punt(p):
                choice = "punt" if kind in PUNT else "fg" if kind in FIELD_GOAL else "go"
                fourth[bucket(to_goal, FIELD_ZONES)][bucket(distance, DISTANCE_BUCKETS)][choice] += 1
                if choice != "go":
                    choices.append((to_goal + 17, choice == "fg"))

            if kind in FIELD_GOAL:
                kicks.append((to_goal + 17, kind == "Field Goal Good"))

            tried = extra_point(p)
            if tried is not None:
                count["xp_good" if tried else "xp_bad"] += 1

            if kind in PUNT:
                count["punts"] += 1
                count["punt_tds"] += kind == "Punt Return Touchdown"
                net = net_punt(p)
                if net is not None and to_goal >= 60:  # far enough back that the goal line does not cap the punt
                    punt_net.append(net)

            if kind in ("Kickoff", "Kickoff Return Touchdown"):
                count["kickoffs"] += 1
                if kind == "Kickoff Return Touchdown":
                    count["kickoff_tds"] += 1
                else:
                    after = next_snap(plays, i)
                    if after and after["down"] == 1:
                        kickoff_start.append(after["yardsToGoal"])

            if kind in {"Interception", "Pass Interception Return", "Fumble Recovery (Opponent)"}:
                after = next_snap(plays, i)
                if after and after["offense"] == p["defense"]:
                    # how far from the "turned around at the line of scrimmage" spot the new drive starts
                    turnover_shift.append(after["yardsToGoal"] - (100 - to_goal))

        final_points.extend(points.values())

    def decision(zone, distance):
        # Thin cells borrow from neighbouring field zones, never from other distances.
        for reach in range(len(FIELD_ZONES)):
            nearby = fourth[max(zone - reach, 0):zone + reach + 1]
            cell = {k: sum(row[distance][k] for row in nearby) for k in ("go", "fg", "punt")}
            total = sum(cell.values())
            if total >= 12:
                break
        return rate(cell["go"], max(total, 1))

    def usual_pass_rate(p):
        made, calls = pass_calls[p["down"] - 1][bucket(p["distance"], DISTANCE_BUCKETS)]
        return made / max(calls, 1)

    def penalty_rates(n):
        """Chance of each, given the engine asks before the snap, then holding, then interference."""
        passing = n["defensiveInterference"] + n["offensiveInterference"]
        fouls = n["defensivePersonalFoul"] + n["offensivePersonalFoul"]
        snaps = n["runs"] + n["dropbacks"] + n["holding"] + passing + fouls
        everything = snaps + n["kicks"] + n["falseStart"] + n["offside"]
        return {
            "falseStart": rate(n["falseStart"], everything),
            "offside": rate(n["offside"], everything),
            "holding": rate(n["holding"], snaps),
            "defensivePersonalFoul": rate(n["defensivePersonalFoul"], snaps),
            "offensivePersonalFoul": rate(n["offensivePersonalFoul"], snaps),
            "defensiveInterference": rate(n["defensiveInterference"], n["dropbacks"] + passing),
            "offensiveInterference": rate(n["offensiveInterference"], n["dropbacks"] + passing),
        }

    attempts = count["completion"] + count["incompletion"] + count["interception"]
    dropbacks = attempts + count["sack"]
    team_games = len(final_points)
    return {
        "rates": {
            "pass": rate(dropbacks, dropbacks + count["rush"]),
            "pickSix": rate(count["pick_sixes"], count["interception"]),
            "fumbleTouchdown": rate(count["fumble_tds"], count["fumbles_lost"]),
            "puntReturnTouchdown": rate(count["punt_tds"], count["punts"]),
            "kickoffReturnTouchdown": rate(count["kickoff_tds"], count["kickoffs"]),
            "extraPoint": rate(count["xp_good"], count["xp_good"] + count["xp_bad"]),
        },
        "penalties": {
            # [home team on offense, road team on offense]
            "rates": {name: list(pair) for name, pair in
                      ((name, [penalty_rates(n)[name] for n in side_counts]) for name in penalty_rates(side_counts[0]))},
            # personal fouls added to a run or pass that stands
            "afterPlay": {
                name: [rate(n[key], n["runs"] + n["dropbacks"]) for n in side_counts]
                for name, key in (("defensivePersonalFoul", "foulOnDefense"),
                                  ("offensivePersonalFoul", "foulOnOffense"))
            },
            "interferenceYards": quantiles(interference_yards, points=21),
        },
        "yards": {
            **{name: quantiles(values) for name, values in yards.items()},
            "puntNet": quantiles(punt_net, trim=0.01),
            "kickoffStart": quantiles(kickoff_start, trim=0.02),
            "turnoverShift": quantiles(turnover_shift),
        },
        "passByDownAndDistance": [[rate(a, max(b, 1)) for a, b in row] for row in pass_calls],
        "goOnFourth": [[decision(z, d) for d in range(len(DISTANCE_BUCKETS))] for z in range(len(FIELD_ZONES))],
        "kicking": {
            "make": distance_curve(kicks),
            "attempt": distance_curve(choices),  # kick rather than punt
            "longest": sorted(d for d, _ in kicks)[int(0.995 * (len(kicks) - 1))],
        },
        "clock": clock_tables(games, usual_pass_rate),
        # Not used by the engine: real-world targets for `npm run validate`.
        "targetsPerTeamGame": {
            "points": round(statistics.mean(final_points), 1),
            "plays": round((dropbacks + count["rush"]) / team_games, 1),
            "rushAttempts": round(count["rush"] / team_games, 1),
            "rushYards": round(count["rush_yards"] / team_games, 1),
            "passAttempts": round(attempts / team_games, 1),
            "passYards": round(count["completion_yards"] / team_games, 1),
            "sacks": round(count["sack"] / team_games, 2),
            "turnovers": round((count["interception"] + count["fumbles_lost"]) / team_games, 2),
            "punts": round(count["punts"] / team_games, 2),
            "fieldGoalsMade": round(sum(good for _, good in kicks) / team_games, 2),
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("year", type=int)
    args = parser.parse_args()

    games = load_games(args.year)
    fbs = {t["school"] for t in raw(args.year, "teams.json")}
    fbs_games = [g for g in games if g["plays"][0]["home"] in fbs and g["plays"][0]["away"] in fbs]
    league = {"source": {"season": args.year, "games": len(games)}, **league_tables(fbs_games)}

    print("Fitting skill ratings (choosing each penalty by predicting later weeks)...")
    teams, skills = fit_all(games, args.year, leverage=False)
    rated = slice(0, len(teams) - 1)  # everyone but the FCS stand-in
    league["scale"], league["homeEdge"], league["penalty"] = {}, {}, {}
    for name in SKILLS:
        fitted = skills[name]
        league["rates"][name] = round(float(1 / (1 + np.exp(-fitted["average"]))), 4)
        spread = np.concatenate([fitted["offense"][rated], fitted["defense"][rated]]).std()
        league["scale"][name] = round(float(spread), 4)
        league["homeEdge"][name] = round(float(fitted["home"]), 4)
        league["penalty"][name] = fitted["penalty"]
        sign = -1 if name in BAD_FOR_OFFENSE else 1
        print(f"  {name:14} average {league['rates'][name]:.3f}  team spread {spread:.3f}  "
              f"talent off {sign * fitted['talent'][0]:+.3f} def {-sign * fitted['talent'][1]:+.3f}  "
              f"home {fitted['home']:+.3f}  penalty {fitted['penalty']}")

    league["scale"] |= fit_tendencies(games, teams, league)["scale"]
    print("Fitting how often each team draws flags...")
    flags = fit_discipline(games, teams, league)
    league["scale"]["discipline"] = round(float(np.concatenate([e[rated] for e in flags.values()]).std()), 4)

    (DATA / f"league-{args.year}.json").write_text(json.dumps(league, separators=(",", ":")), encoding="utf-8")
    print(f"Calibrated from {len(games)} games -> {DATA.relative_to(ROOT)}/league-{args.year}.json")
    print("targets:", league["targetsPerTeamGame"])
    print("tendency spreads:", {k: league["scale"][k] for k in ("kicking", "range", "punting", "pace", "aggression")})
    print("kick curves:", league["kicking"])
    print("extra point rate:", league["rates"]["extraPoint"])


if __name__ == "__main__":
    main()
