"""
Fits the starting point of the Kalman team strength filter (src/season/kalman.ts): for every team, a preseason
strength mu0 (points better than an average FBS team on a neutral field) and how unsure we are of it, sigma0.

Realized strength of each past season comes from the games alone: a ridge regression of Huber-capped margins on
who played whom, with a home field term (no betting lines or third-party ratings). Then, over 2022-2026:

  mean model      strength = a + b x (last season's strength, the average of the seasons before, roster talent,
                  returning usage, net transfer portal quality, a new head coach, newly in FBS)
  variance model  var(strength - mean) = sigma0^2 + (the error of measuring a team from its ~12 games)
                  sigma0^2 = exp(c0 + c x (how inconsistent the program has been, returning usage, portal turnover,
                  a new head coach, years the coach has been there, roster talent, newly in FBS))

The variance coefficients have a sign each (an inconsistent history, portal turnover and a new coach can only add
uncertainty; returning production, a long-serving coach and talent can only remove it), so the fit cannot reward
a team for the wrong reason. Also fitted, on the real games: the game-to-game noise, how hard a blowout counts
(the Huber cap) and how much strength drifts from week to week. Writes data/kalman.json.

Needs data/raw/cfbd: games_regular.json for 2017-19 and 2021-26, talent, teams, returning, transfers for 2022-26
and coaches.json (2026). Usage: python scripts/fit_strength.py
"""
import json
import re
from collections import defaultdict

import numpy as np
from scipy.optimize import minimize

from fit import talent_scores, team_list
from playdata import ROOT, raw

YEARS = [2022, 2023, 2024, 2025, 2026]  # seasons the prior is fitted and checked on
HISTORY = [2017, 2018, 2019, 2021]  # earlier seasons, only for last season's strength and program consistency (2020 skipped)
CAP = 28.0  # margins are capped here when measuring a season's strength
RIDGE = 2.0
FCS = "FCS"


def slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def season_games(year: int) -> list:
    """(home, away, home points, away points, neutral, week) for played games; teams outside FBS are 'FCS'."""
    rows = []
    for g in raw(year, "games_regular.json"):
        if not g["completed"] or g["homePoints"] is None:
            continue
        side = lambda who: g[f"{who}Team"] if g[f"{who}Classification"] == "fbs" else FCS
        rows.append((side("home"), side("away"), g["homePoints"], g["awayPoints"], bool(g["neutralSite"]), g["week"]))
    return rows


def realized_strength(games: list) -> tuple:
    """Ridge ratings in points vs the FBS average, how many games each team played, the noise left in a margin and the home edge."""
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
    rating = {t: beta[index[t]] for t in names}
    fbs = [t for t in names if t != FCS]
    mean = np.mean([rating[t] for t in fbs])
    count = defaultdict(int)
    for home, away, *_ in games:
        count[home] += 1
        count[away] += 1
    noise = float(np.var(y - X @ beta) * len(games) / (len(games) - n))
    return {t: rating[t] - mean for t in names}, count, noise, float(beta[n])


def main() -> None:
    ratings, counts, noises, edges = {}, {}, [], []
    for year in HISTORY + YEARS:
        ratings[year], counts[year], noise, home_edge = realized_strength(season_games(year))
        noises.append(noise)
        edges.append(home_edge)
        print(f"{year}: {len([t for t in ratings[year] if t != FCS])} FBS teams, margin noise sd {noise ** 0.5:.1f}, home edge {home_edge:.1f}")
    game_noise = float(np.mean(noises))
    home_edge = float(np.mean(edges))

    # head coach of each team in each year, from the one coaches.json
    head = {}
    for coach in raw(2026, "coaches.json"):
        for s in coach["seasons"]:
            head[(s["school"], s["year"])] = coach["id"]

    rows = []
    for year in YEARS:
        teams = [t for t in team_list(year) if t != FCS]
        talent = dict(zip(teams, talent_scores(year, teams)))
        usage = {t["team"]: t["usage"] for t in raw(year, "returning.json") if t["usage"] is not None}
        mean_usage = np.mean(list(usage.values()))
        portal = defaultdict(lambda: [0.0, 0.0])  # quality coming in, going out
        for p in raw(year, "transfers.json"):
            quality = max((p["rating"] or 0.0) - 0.80, 0.0)
            if p["destination"]:
                portal[p["destination"]][0] += quality
            if p["origin"]:
                portal[p["origin"]][1] += quality
        earlier = [y for y in HISTORY + YEARS if y < year][-5:]
        for team in teams:
            past = [ratings[y][team] for y in earlier if team in ratings[y]]
            last_year = year - 1 if year - 1 != 2020 else 2019
            last = ratings[last_year].get(team)
            tenure = 0
            while tenure < 10 and head.get((team, year - 1 - tenure)) == head.get((team, year)) and head.get((team, year)) is not None:
                tenure += 1
            rows.append({
                "year": year, "team": team, "y": ratings[year][team], "games": counts[year][team],
                "last": 0.0 if last is None else last, "newFbs": float(last is None),
                "hist": float(np.mean(past)) if past else 0.0,
                "inconsistent": float(np.std(past)) if len(past) >= 2 else np.nan,
                "talent": float(talent[team]), "returning": usage.get(team, mean_usage) - mean_usage,
                "net": portal[team][0] - portal[team][1], "turnover": portal[team][0] + portal[team][1],
                "newCoach": float(head.get((team, year)) != head.get((team, year - 1))), "tenure": float(tenure),
            })
    # a team without two earlier seasons gets the typical inconsistency
    typical = float(np.nanmedian([r["inconsistent"] for r in rows]))
    for r in rows:
        if np.isnan(r["inconsistent"]):
            r["inconsistent"] = typical
    print(f"{len(rows)} team seasons; typical inconsistency {typical:.1f} points")

    MEAN = ["last", "hist", "talent", "returning", "net", "newCoach", "newFbs"]
    VARIANCE = ["inconsistent", "returning", "turnover", "newCoach", "tenure", "talent", "newFbs"]
    SIGNS = {"inconsistent": (0, None), "returning": (None, 0), "turnover": (0, None), "newCoach": (0, None),
             "tenure": (None, 0), "talent": (None, 0), "newFbs": (0, None)}
    column = lambda keys: np.array([[r[k] for k in keys] for r in rows])
    scale = {k: (float(np.mean([r[k] for r in rows])), float(np.std([r[k] for r in rows]))) for k in set(MEAN + VARIANCE)}
    z = lambda keys: np.array([[(r[k] - scale[k][0]) / scale[k][1] for k in keys] for r in rows])
    y = np.array([r["y"] for r in rows])
    measure = game_noise / np.array([r["games"] for r in rows])  # variance of measuring a team from its games
    years = np.array([r["year"] for r in rows])

    def fit_mean(train):
        A = np.column_stack([np.ones(len(rows)), z(MEAN)])
        return np.linalg.lstsq(A[train], y[train], rcond=None)[0], A

    def fit_variance(train, resid):
        Z = z(VARIANCE)
        def loss(c):
            var = np.exp(c[0] + Z[train] @ c[1:]) + measure[train]
            return 0.5 * np.sum(np.log(var) + resid[train] ** 2 / var)
        bounds = [(None, None)] + [SIGNS[k] for k in VARIANCE]
        start = np.concatenate([[np.log(25.0)], np.zeros(len(VARIANCE))])
        return minimize(loss, start, method="L-BFGS-B", bounds=bounds).x, Z

    def loglik(c, Z, resid, rows_):
        var = np.exp(c[0] + Z[rows_] @ c[1:]) + measure[rows_]
        return float(np.mean(-0.5 * (np.log(2 * np.pi * var) + resid[rows_] ** 2 / var)))

    print("\nLeave one season out: predicting a team's strength before its season")
    base_err, fit_err, ll_flat, ll_fit = [], [], [], []
    for held in YEARS:
        train, test = years != held, years == held
        beta, A = fit_mean(train)
        resid = y - A @ beta
        c, Z = fit_variance(train, resid)
        flat = np.zeros(len(VARIANCE))
        c_flat = minimize(lambda v: -loglik(np.concatenate([v, flat]), Z, resid, train) * train.sum(), [np.log(25.0)], method="L-BFGS-B").x
        base_err.append(np.sqrt(np.mean((y[test] - np.array([r["last"] for r in rows])[test]) ** 2)))
        fit_err.append(np.sqrt(np.mean(resid[test] ** 2)))
        ll_flat.append(loglik(np.concatenate([c_flat, flat]), Z, resid, test))
        ll_fit.append(loglik(c, Z, resid, test))
        print(f"  {held}: strength error rms {fit_err[-1]:.2f} points (last season's strength alone {base_err[-1]:.2f}); "
              f"log-likelihood per team, one sigma0 for all {ll_flat[-1]:.3f}, from the factors {ll_fit[-1]:.3f}")
    print(f"  mean: error {np.mean(fit_err):.2f} (last season alone {np.mean(base_err):.2f}); log-likelihood {np.mean(ll_flat):.3f} -> {np.mean(ll_fit):.3f}")

    everyone = np.ones(len(rows), bool)
    beta, A = fit_mean(everyone)
    resid = y - A @ beta
    c, Z = fit_variance(everyone, resid)
    print("\nmean model (per standard deviation of each factor):", dict(zip(["intercept"] + MEAN, np.round(beta, 2))))
    print("variance model, log-variance per standard deviation:", dict(zip(["intercept"] + VARIANCE, np.round(c, 2))))
    sigma = np.sqrt(np.exp(c[0] + Z @ c[1:]))
    mu = A @ beta

    last = years == YEARS[-1]
    order = np.argsort(sigma[last])
    names = [r["team"] for r, keep in zip(rows, last) if keep]
    print(f"\n{YEARS[-1]} sigma0 (points), smallest: " + ", ".join(f"{names[i]} {sigma[last][i]:.1f}" for i in order[:8]))
    print(f"{YEARS[-1]} sigma0, largest: " + ", ".join(f"{names[i]} {sigma[last][i]:.1f}" for i in order[-6:]))
    print(f"sigma0 overall: min {sigma.min():.1f}, median {np.median(sigma):.1f}, max {sigma.max():.1f}; "
          f"sd of what the means leave over {np.std(resid):.1f}")

    # --- the filter on the real games: how fast strength drifts and how hard a blowout counts
    prior = {(r["year"], r["team"]): (mu[i], sigma[i]) for i, r in enumerate(rows)}
    fcs_level = {y_: ratings[y_][FCS] for y_ in YEARS}

    def run_filter(drift: float, cap: float, noise: float, update: bool):
        total, count, squares = 0.0, 0, 0.0
        for year in YEARS:
            belief = {t: [m, s * s] for (y_, t), (m, s) in prior.items() if y_ == year}
            by_week = defaultdict(list)
            for g in season_games(year):
                by_week[g[5]].append(g)
            for week in sorted(by_week):
                changes = defaultdict(lambda: [0.0, 0.0])
                for home, away, hp, ap, neutral, _ in by_week[week]:
                    if home not in belief and away not in belief:
                        continue
                    edge = 0.0 if neutral else home_edge
                    mh, vh = belief.get(home, [fcs_level[year], 25.0])
                    ma, va = belief.get(away, [fcs_level[year], 25.0])
                    expected = mh - ma + edge
                    innovation = (hp - ap) - expected
                    s2 = vh + va + noise
                    total += -0.5 * (np.log(2 * np.pi * s2) + innovation ** 2 / s2)
                    squares += innovation ** 2
                    count += 1
                    if update:
                        step = np.clip(innovation, -cap, cap)
                        for team, sign, own, other in ((home, 1, vh, va), (away, -1, va, vh)):
                            if team in belief:
                                gain = own / s2
                                changes[team][0] += sign * gain * step
                                changes[team][1] += gain * own
                for team, (dm, dv) in changes.items():
                    belief[team][0] += dm
                    belief[team][1] = max(belief[team][1] - dv, 1.0)
                for team in belief:
                    belief[team][1] += drift
        return total / count, np.sqrt(squares / count)

    print("\nThe filter on the real games of 2022-26 (predicting each game before it is played):")
    flat_ll, flat_rms = run_filter(0.0, CAP, game_noise, update=False)
    print(f"  prior only, no updating: log-likelihood {flat_ll:.4f} per game, margin error rms {flat_rms:.2f}")
    # the cap is always one of the Huber caps; "no cap" is only shown for comparison
    results = {}
    for drift in (1.0, 2.0, 4.0, 6.0, 8.0, 12.0):
        for cap in (14.0, 21.0, 28.0, 1000.0):
            for noise_scale in (0.9, 1.0, 1.1):
                ll, rms = run_filter(drift, cap, game_noise * noise_scale, update=True)
                if (cap not in results) or ll > results[cap][0]:
                    results[cap] = (ll, rms, drift, cap, noise_scale)
    for cap, (ll, rms, drift, _, noise_scale) in sorted(results.items()):
        label = "no cap" if cap == 1000.0 else f"cap {cap:g}"
        print(f"  filter, {label:7s}: log-likelihood {ll:.4f} per game, margin error rms {rms:.2f} (drift {drift:g} points^2 a week, game noise x{noise_scale})")
    ll, rms, drift, cap, noise_scale = max((r for c, r in results.items() if c < 1000.0), key=lambda r: r[0])
    print(f"  chosen: cap {cap:g}, drift {drift:g}, game noise x{noise_scale}")

    out = {
        "years": YEARS, "mean": {"intercept": float(beta[0]), **{k: float(b) for k, b in zip(MEAN, beta[1:])}},
        "variance": {"intercept": float(c[0]), **{k: float(b) for k, b in zip(VARIANCE, c[1:])}},
        "scale": {k: list(v) for k, v in scale.items()},
        "gameNoise": round(game_noise * noise_scale, 2), "cap": cap, "drift": drift, "homeEdge": round(home_edge, 2),
        "fcsLevel": round(float(np.mean(list(fcs_level.values()))), 2), "fcsVariance": 25.0,
        "priors": {str(year): {slug(r["team"]): [round(float(mu[i]), 2), round(float(sigma[i]), 2)]
                               for i, r in enumerate(rows) if r["year"] == year} for year in YEARS},
    }
    (ROOT / "data" / "kalman.json").write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
    print("\nwrote data/kalman.json")


if __name__ == "__main__":
    main()
