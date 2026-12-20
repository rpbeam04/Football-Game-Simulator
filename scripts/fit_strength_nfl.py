"""
Fits the starting point of the team strength filter for the NFL (src/season/kalman.ts), from results alone: for every team a preseason
strength mu0 (points better than an average team on a neutral field) and how unsure we are of it, sigma0.

Each season's realized strength is a ridge regression of capped margins on who played whom, with a home field term.
Over 2003-2025:

  mean model      strength = b1 x (last season's strength) + b2 x (the average of the two seasons before that)
  variance        sigma0^2 = what the mean leaves over, minus the error of measuring a team from its 16 or 17 games

Also fitted, on the real games: how hard a blowout counts (the Huber cap), the game-to-game noise and how much strength
drifts from week to week (each game judged by the filter before it is played). Writes data/nfl/kalman.json; the points
one engine rating shift is worth (pointsPerShift) is written by `LEAGUE=nfl node scripts/strength_scale.ts`.

Needs data/raw/nfl/<year>/games_regular.json and teams.json for 1999-2025 (nfl_fetch.py --games-only).
Usage: LEAGUE=nfl python scripts/fit_strength_nfl.py
"""
import json
from collections import defaultdict

import numpy as np

from playdata import DATA, NFL, raw

if not NFL:
    raise SystemExit("Run with LEAGUE=nfl")

YEARS = list(range(1999, 2026))  # seasons with every game played
FIT_YEARS = [y for y in YEARS if y >= 2003]  # need two seasons of history
FILTER_YEARS = [y for y in YEARS if y >= 2010]
OUTPUT_YEARS = [2002, 2007, 2013, 2018, 2023, 2024, 2025, 2026]
CAP = 28.0
RIDGE = 2.0


def results(year: int) -> list:
    """(home, away, home points, away points, neutral, week) with franchise ids, for played regular-season games."""
    slug = {t["school"]: t.get("slug") or t["school"] for t in raw(year, "teams.json")}
    return [(slug[g["homeTeam"]], slug[g["awayTeam"]], g["homePoints"], g["awayPoints"], bool(g["neutralSite"]), g["week"])
            for g in raw(year, "games_regular.json") if g["completed"] and g["homePoints"] is not None]


def realized(games: list):
    """Ridge ratings in points vs the average team, games played, the margin noise variance and the home edge."""
    names = sorted({t for g in games for t in g[:2]})
    index = {t: i for i, t in enumerate(names)}
    n = len(names)
    X, y = np.zeros((len(games), n + 1)), np.zeros(len(games))
    for k, (home, away, hp, ap, neutral, _) in enumerate(games):
        X[k, index[home]], X[k, index[away]] = 1.0, -1.0
        X[k, n] = 0.0 if neutral else 1.0
        y[k] = np.clip(hp - ap, -CAP, CAP)
    penalty = RIDGE * np.eye(n + 1)
    penalty[n, n] = 0.0
    beta = np.linalg.solve(X.T @ X + penalty, X.T @ y)
    mean = np.mean(beta[:n])
    count = defaultdict(int)
    for home, away, *_ in games:
        count[home] += 1
        count[away] += 1
    noise = float(np.var(y - X @ beta) * len(games) / (len(games) - n))
    return {t: float(beta[index[t]] - mean) for t in names}, count, noise, float(beta[n])


def main() -> None:
    ratings, counts, noises, edges = {}, {}, [], []
    for year in YEARS:
        ratings[year], counts[year], noise, edge = realized(results(year))
        noises.append(noise)
        edges.append(edge)
    game_noise, home_edge = float(np.mean(noises)), float(np.mean(edges))
    print(f"{len(YEARS)} seasons: margin noise sd {game_noise ** 0.5:.1f}, home edge {home_edge:.2f} (recent: {np.mean(edges[-10:]):.2f})")

    def features(year: int, team: str):
        last = ratings.get(year - 1, {}).get(team)
        before = [ratings[y][team] for y in (year - 2, year - 3) if y in ratings and team in ratings[y]]
        return [0.0 if last is None else last, float(np.mean(before)) if before else 0.0]

    rows = [(year, team, features(year, team), ratings[year][team], counts[year][team])
            for year in FIT_YEARS for team in ratings[year]]
    A = np.array([r[2] for r in rows])
    y = np.array([r[3] for r in rows])
    measure = np.mean([game_noise / r[4] for r in rows])
    beta = np.linalg.lstsq(A, y, rcond=None)[0]
    residual = y - A @ beta
    sigma2 = max(float(np.var(residual)) - measure, 4.0)
    print(f"strength = {beta[0]:.2f} x last season + {beta[1]:.2f} x average of the two before; "
          f"error sd {np.std(residual):.2f}, measurement noise sd {measure ** 0.5:.2f} -> sigma0 {sigma2 ** 0.5:.2f} points")
    print(f"  last season alone: error sd {np.std(y - A[:, 0] * np.polyfit(A[:, 0], y, 1)[0]):.2f}; no information: {np.std(y):.2f}")

    prior = {(year, team): float(np.dot(beta, features(year, team))) for year in YEARS for team in ratings[year]}

    def run_filter(drift: float, cap: float, noise: float, update: bool) -> tuple:
        total, count, squares = 0.0, 0, 0.0
        for year in FILTER_YEARS:
            belief = {t: [m, sigma2] for (y_, t), m in prior.items() if y_ == year}
            by_week = defaultdict(list)
            for g in results(year):
                by_week[g[5]].append(g)
            for week in sorted(by_week):
                changes = defaultdict(lambda: [0.0, 0.0])
                for home, away, hp, ap, neutral, _ in by_week[week]:
                    mh, vh = belief[home]
                    ma, va = belief[away]
                    innovation = (hp - ap) - (mh - ma + (0.0 if neutral else home_edge))
                    s2 = vh + va + noise
                    total += -0.5 * (np.log(2 * np.pi * s2) + innovation ** 2 / s2)
                    squares += innovation ** 2
                    count += 1
                    if update:
                        step = np.clip(innovation, -cap, cap)
                        for team, sign, own in ((home, 1, vh), (away, -1, va)):
                            gain = own / s2
                            changes[team][0] += sign * gain * step
                            changes[team][1] += gain * own
                for team, (dm, dv) in changes.items():
                    belief[team][0] += dm
                    belief[team][1] = max(belief[team][1] - dv, 1.0)
                for team in belief:
                    belief[team][1] += drift
        return total / count, float(np.sqrt(squares / count))

    ll, rms = run_filter(0.0, CAP, game_noise, update=False)
    print(f"\nThe filter on the games of {FILTER_YEARS[0]}-{FILTER_YEARS[-1]}, each judged before it is played:")
    print(f"  prior only, no updating: log-likelihood {ll:.4f} per game, margin error rms {rms:.2f}")
    best = None
    for drift in (0.0, 0.25, 0.5, 1.0, 2.0, 4.0):
        for cap in (14.0, 21.0, 28.0):
            for scale in (0.9, 1.0, 1.1):
                ll, rms = run_filter(drift, cap, game_noise * scale, update=True)
                if best is None or ll > best[0]:
                    best = (ll, rms, drift, cap, scale)
    ll, rms, drift, cap, scale = best
    print(f"  chosen: cap {cap:g}, drift {drift:g} points^2 a week, game noise x{scale}: log-likelihood {ll:.4f}, margin error rms {rms:.2f}")

    out = {
        "years": FIT_YEARS, "mean": {"last": float(beta[0]), "before": float(beta[1])}, "sigma0": round(sigma2 ** 0.5, 2),
        "gameNoise": round(game_noise * scale, 2), "cap": cap, "drift": drift, "homeEdge": round(float(np.mean(edges[-10:])), 2),
        "fcsLevel": 0, "fcsVariance": 25.0, "pointsPerShift": 10.0, "drawScale": 0.7,
        "priors": {str(year): {team: [round(prior.get((year, team), 0.0), 2), round(sigma2 ** 0.5, 2)]
                               for team in sorted(ratings.get(year, {}))}
                   for year in OUTPUT_YEARS if year in YEARS},
    }
    # a season that is not finished (or not fetched) has no ratings of its own: priors come from the seasons before it
    for year in OUTPUT_YEARS:
        if year in YEARS:
            continue
        teams = [t["slug"] for t in raw(year, "teams.json")]
        out["priors"][str(year)] = {t: [round(float(np.dot(beta, features(year, t))), 2), round(sigma2 ** 0.5, 2)] for t in teams}
    (DATA / "kalman.json").write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
    print("\nwrote data/nfl/kalman.json (pointsPerShift is set by scripts/strength_scale.ts)")


if __name__ == "__main__":
    main()
