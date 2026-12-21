"""
How good are the predictions? For each week, ratings are rebuilt from earlier
games only, then that week is simulated and compared with the real results.
Betting lines are used as a second yardstick, never as an input.

Usage: python scripts/evaluate.py 2026 [--first-week 7] [--talent 0] [--penalty 2]
"""
import argparse
import json
import statistics
import subprocess

import numpy as np

import fit

from build_teams import build, write
from collections import Counter, defaultdict

from playdata import DATA, RAW, ROOT, TEAM_PREFIX, load_games, raw


def results_and_lines(year: int) -> list:
    """Played FBS games with a final score and a closing line."""
    fbs = {t["school"] for t in raw(year, "teams.json")}
    neutral = {g["id"] for kind in ("regular", "postseason") for g in raw(year, f"games_{kind}.json")
               if g.get("neutralSite")}
    rows = []
    for kind in ("regular", "postseason"):
        for game in raw(year, f"lines_{kind}.json"):
            spreads = [line["spread"] for line in game["lines"] if line.get("spread") is not None]
            if spreads and game["homeScore"] is not None and {game["homeTeam"], game["awayTeam"]} <= fbs:
                rows.append({
                    "id": game["id"], "home": game["homeTeam"], "away": game["awayTeam"],
                    "week": game["week"] if kind == "regular" else 100 + game["week"],
                    "neutralSite": game["id"] in neutral,
                    "actual": game["homeScore"] - game["awayScore"],
                    "line": -statistics.median(spreads),
                })
    return rows


def slope(x, y) -> float:
    """y = slope * x: 1.0 means the gaps between teams are the right size."""
    x, y = np.array(x), np.array(y)
    return float(x @ y / (x @ x))


def rms(values) -> float:
    return float(np.sqrt(np.mean(np.square(values))))


def report(rows: list) -> None:
    mean = np.array([r["mean"] for r in rows])
    actual = np.array([r["actual"] for r in rows])
    line = np.array([r["line"] for r in rows])
    win = np.array([r["homeWin"] for r in rows])
    won = (actual > 0).astype(float)

    print(f"\n{len(rows)} games predicted from earlier games only")
    print(f"  points missed by (rms):   model {rms(actual - mean):.2f}   betting line {rms(actual - line):.2f}")
    print(f"  winners picked:           model {np.mean((mean > 0) == (actual > 0)):.1%}   "
          f"betting line {np.mean((line > 0) == (actual > 0)):.1%}")
    print(f"  model vs line (rms):      {rms(mean - line):.2f}")
    print(f"  gap size (1.0 = right):   actual per model point {slope(mean, actual):.2f}   "
          f"line per model point {slope(mean, line):.2f}")
    print(f"  spread of results:        real misses {np.std(actual - mean):.1f}   "
          f"simulated games {np.mean([r['sd'] for r in rows]):.1f}")
    print(f"  win probability error (Brier, lower is better): {np.mean((win - won) ** 2):.3f}")

    print("  favorite's win chance: predicted vs real")
    favorite = np.maximum(win, 1 - win)
    favorite_won = np.where(win >= 0.5, won, 1 - won)
    for low, high in [(0.5, 0.6), (0.6, 0.7), (0.7, 0.8), (0.8, 0.9), (0.9, 1.01)]:
        group = (favorite >= low) & (favorite < high)
        if group.any():
            print(f"    {low:.0%}-{min(high, 1):.0%}: {group.sum():3} games, predicted "
                  f"{favorite[group].mean():.0%}, won {favorite_won[group].mean():.0%}")


def season_records(rows: list) -> None:
    """
    Are teams' win totals as surprising as the simulation says they should be?
    Each team's (actual wins - expected wins) is divided by the simulated
    standard deviation. Above 1.0 means real records vary more than simulated ones.
    """
    teams = {}
    for r in rows:
        for name, p, won in ((r["home"], r["homeWin"], r["actual"] > 0), (r["away"], 1 - r["homeWin"], r["actual"] < 0)):
            teams.setdefault(name, []).append((p, won))
    scores = np.array([
        (sum(won for _, won in games) - sum(p for p, _ in games)) / np.sqrt(sum(p * (1 - p) for p, _ in games))
        for games in teams.values() if len(games) >= 4
    ])
    print(f"  team records over these weeks: surprise {np.sqrt(np.mean(scores ** 2)):.2f} (1.0 = right), "
          f"{np.mean(np.abs(scores) > 2):.0%} of teams beyond 2 standard deviations (about 5% expected)")


def blend_prior(teams: list, prev: dict, played: dict, games: float, keep: float) -> None:
    """
    Pulls each team's ratings toward `keep` times last season's (a team's strength carries over only in part), counting last
    season as worth `games` games against the `played` games of this one. Rewrites the ratings in place.
    """
    def mix(now, before, weight):
        if isinstance(now, dict):
            return {k: mix(v, before.get(k, 0.0), weight) for k, v in now.items()}
        return round((1 - weight) * now + weight * keep * before, 2)

    for team in teams:
        old = prev.get(team["id"])
        if not old:
            continue
        weight = games / (games + played.get(team["name"], 0))
        for group in ("offense", "defense", "specialTeams", "discipline", "leverage"):
            if group in team and group in old:
                team[group] = mix(team[group], old[group], weight)


def game_passers(games: list) -> dict:
    """game id -> {team name: the passer with the most dropbacks that day}; NFL only (the play files name the passer)."""
    found = {}
    for game in games:
        counts = {}
        for play in game["plays"]:
            if play.get("passer"):
                team = counts.setdefault(play["offense"], {})
                team[play["passer"]] = team.get(play["passer"], 0) + 1
        found[game["id"]] = {name: max(c, key=c.get) for name, c in counts.items()}
    return found


def game_receivers_out(games: list, teams: list) -> dict:
    """game id -> {team name: ids of the listed receivers who were not targeted at all although their share said they would be about three times}; NFL."""
    listed = {t["name"]: [r for r in t.get("receivers", []) if r["id"] != "replacement"] for t in teams}
    found = {}
    for game in games:
        targets = {}
        for play in game["plays"]:
            if play.get("target"):
                team = targets.setdefault(play["offense"], {})
                team[play["target"]] = team.get(play["target"], 0) + 1
        found[game["id"]] = {name: [r["id"] for r in listed.get(name, []) if r["share"] * sum(t.values()) >= 3 and r["id"] not in t]
                             for name, t in targets.items()}
    return found


def game_defenders_out(year: int, games: list, teams: list) -> dict:
    """game id -> {team name: ids of the listed defenders who were on the field for under 10% of its defensive snaps}; NFL 2016 to 2025."""
    file = json.loads((RAW / str(year) / "participation.json").read_text(encoding="utf-8"))
    who = [p[0] for p in file["players"]]
    listed = {t["name"]: [d["id"] for d in t.get("defenders", []) if d["id"] != "replacement"] for t in teams}
    found = {}
    for game in games:
        lineups = file["games"].get(game["plays"][0]["gameId"], {}) if game["plays"] else {}
        snaps, plays = defaultdict(Counter), Counter()
        for play in game["plays"]:
            lineup = lineups.get(str(play["playNumber"]))
            if lineup and play["defense"]:
                plays[play["defense"]] += 1
                snaps[play["defense"]].update(who[i] for i in lineup[1])
        found[game["id"]] = {name: [d for d in listed.get(name, []) if snaps[name][d] < 0.10 * plays[name]] for name in plays}
    return found


def evaluate(year: int, first_week: int, talent: float, penalty: float, simulations: int, leverage: bool = True, prior=None,
             oracle: bool = False, qb_weight: float = 1.0, oracle_receivers: bool = False, receiver_weight: float = 1.0, oracle_defenders: bool = False, defender_weight: float = 1.0) -> list:
    """oracle: each side plays the quarterback who really threw most that day (his rating from earlier games only)."""
    folder = DATA / "eval"
    folder.mkdir(exist_ok=True)
    games = load_games(year)
    rows = [r for r in results_and_lines(year) if r["week"] >= first_week]
    passers = game_passers(games) if oracle else {}
    out_of, absent = {}, {}

    jobs = []
    for week in sorted({r["week"] for r in rows}):
        path = folder / f"teams_week{week}.json"
        before = [g for g in games if g["week"] < week]
        teams = build(year, before, talent, penalty, leverage, before_week=week, lineups=oracle_defenders)
        if prior:
            previous = json.loads((DATA / "teams" / f"{TEAM_PREFIX}-{year - 1}.json").read_text(encoding="utf-8"))
            played = {}
            for g in before:
                for name in {p["offense"] for p in g["plays"]} | {p["defense"] for p in g["plays"]}:
                    played[name] = played.get(name, 0) + 1
            blend_prior(teams, {t["id"]: t for t in previous["teams"]}, played, *prior)
        write(teams, path, year)
        if oracle_receivers:
            out_of = game_receivers_out([g for g in games if g["week"] == week], teams)
        if oracle_defenders:
            absent = game_defenders_out(year, [g for g in games if g["week"] == week], teams)
        jobs += [{**r, "teamsFile": str(path), **({"qbWeight": qb_weight, "homeQb": passers[r["id"]].get(r["home"]), "awayQb": passers[r["id"]].get(r["away"])}
                                                 if oracle and r["id"] in passers else {}),
                                                 **({"receiverWeight": receiver_weight, "homeOut": out_of[r["id"]].get(r["home"], []), "awayOut": out_of[r["id"]].get(r["away"], [])}
                                                    if oracle_receivers and r["id"] in out_of else {}),
                                                 **({"defenderWeight": defender_weight, "homeAbsent": absent[r["id"]].get(r["home"], []), "awayAbsent": absent[r["id"]].get(r["away"], [])}
                                                    if oracle_defenders and r["id"] in absent else {})} for r in rows if r["week"] == week]

    payload = {"season": year, "jobs": jobs, "simulations": simulations}
    (folder / "jobs.json").write_text(json.dumps(payload), encoding="utf-8")
    subprocess.run(["node", "scripts/predict.ts", str(folder / "jobs.json"), str(folder / "predictions.json")],
                   cwd=ROOT, check=True)
    predicted = {p["id"]: p for p in json.loads((folder / "predictions.json").read_text(encoding="utf-8"))}
    return [{**r, **predicted[r["id"]]} for r in rows]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("year", type=int)
    parser.add_argument("--first-week", type=int, default=7)
    parser.add_argument("--talent", type=float, default=1.0, help="0 removes the roster talent starting point")
    parser.add_argument("--penalty", type=float, default=1.0, help="multiplies how hard ratings are pulled to average")
    parser.add_argument("--simulations", type=int, default=1000)
    parser.add_argument("--prior", type=float, nargs=2, metavar=("GAMES", "KEEP"), help="start from last season: it counts as GAMES games and keeps KEEP of its ratings")
    parser.add_argument("--oracle-qb", action="store_true", help="NFL: play the quarterbacks who really played (tests what knowing them is worth)")
    parser.add_argument("--oracle-receivers", action="store_true", help="NFL: leave out the receivers who really missed the game")
    parser.add_argument("--receiver-weight", type=float, default=1.0, help="with --oracle-receivers: scales how far they move their team")
    parser.add_argument("--oracle-defenders", action="store_true", help="NFL 2016-2025: leave out the defenders who really missed the game")
    parser.add_argument("--defender-weight", type=float, default=1.0, help="with --oracle-defenders: scales how far they move their team")
    parser.add_argument("--qb-weight", type=float, default=1.0, help="with --oracle-qb: scales how far a quarterback moves his team")
    parser.add_argument("--no-leverage", action="store_true", help="leave the third/fourth down and red zone ratings out")
    parser.add_argument("--leverage-penalty", type=float, help="how much harder the leverage effects are pulled to zero (default in fit.py)")
    args = parser.parse_args()
    if args.leverage_penalty:
        fit.LEVERAGE_PENALTY = args.leverage_penalty
    rows = evaluate(args.year, args.first_week, args.talent, args.penalty, args.simulations, not args.no_leverage, args.prior, args.oracle_qb, args.qb_weight, args.oracle_receivers, args.receiver_weight, args.oracle_defenders, args.defender_weight)
    report(rows)
    season_records(rows)


if __name__ == "__main__":
    main()
