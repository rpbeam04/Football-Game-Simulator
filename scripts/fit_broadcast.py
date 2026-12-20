"""
Fits the NFL broadcast model from the real schedules (nflverse, ET kickoff times) and writes data/nfl/broadcast.json:
  - how many games each TV window holds in a week, per era
  - how much a game's chance of a prime-time slot depends on how good the two teams are (their win percentage going in)
    and on the teams themselves ("brand": a ridge-regularized team effect left after quality)
Run: LEAGUE=nfl python3 scripts/fit_broadcast.py   (needs data/raw/nfl/<year>/games_regular.json for 2006-2025)
"""
import datetime
import json
import os
from collections import Counter, defaultdict

import numpy as np
from scipy.optimize import minimize

ROOT = os.path.join(os.path.dirname(__file__), "..")
RAW = os.path.join(ROOT, "data", "raw", "nfl")
YEARS = range(2006, 2026)
FIT_YEARS = range(2012, 2026)  # prime-time picks (flex, the Thursday package) look much like today's from here
RECENCY = 0.85  # a season counts this much of the one after it, so teams whose draw has changed (the Bills) are judged on today
PRIOR_GAMES = 4  # a team's last-season win percentage counts as this many games
ERAS = [(2002, 2005), (2006, 2011), (2012, 2021), (2022, 2026)]


ALIAS = {"JAC": "JAX", "ARZ": "ARI", "HST": "HOU", "BLT": "BAL", "CLV": "CLE", "SL": "LA", "OAK": "LV", "SD": "LAC", "STL": "LA", "LAR": "LA", "WSH": "WAS"}  # franchises that moved or renamed
by_abbr = {t["abbreviation"]: t["slug"] for t in json.load(open(os.path.join(RAW, "2025", "teams.json")))}


def window(date):
    """The TV window of a kickoff (Eastern time), or None for holiday and one-off games."""
    hour, minute = date.hour, date.minute
    day = date.strftime("%a")
    if day == "Thu":
        return "thu" if hour >= 18 else None
    if day == "Mon":
        return "mon" if hour >= 18 or hour == 9 else None  # old files store 9:00 PM as 09:00
    if day == "Sat":
        return "sat"
    if day != "Sun":
        return None
    if hour < 12:
        return "intl"
    if hour < 15:
        return "early"
    if hour < 18:
        return "late425" if minute >= 20 else "late405"
    return "sun"


def load(year):
    games = json.load(open(os.path.join(RAW, str(year), "games_regular.json")))
    slug = {t["school"]: by_abbr[ALIAS.get(t["abbreviation"], t["abbreviation"])] for t in json.load(open(os.path.join(RAW, str(year), "teams.json")))}
    out = []
    for g in games:
        out.append({
            "week": g["week"], "home": slug[g["homeTeam"]], "away": slug[g["awayTeam"]],
            "when": window(datetime.datetime.fromisoformat(g["startDate"])),
            "hp": g["homePoints"], "ap": g["awayPoints"],
        })
    return out


def capacities():
    """Average games per window in weeks 2 to 16, by era."""
    result = []
    for lo, hi in ERAS:
        counts, weeks = Counter(), 0
        for year in range(lo, min(hi, 2025) + 1):
            games = load(year)
            for week in range(2, 17):
                counts.update(g["when"] for g in games if g["week"] == week)
                weeks += 1
        result.append({"from": lo, **{k: round(v / weeks, 2) for k, v in counts.items() if k}})
    return result


def rows():
    """One row per game: features at kickoff and whether it was in a prime-time window."""
    teams = sorted({g["home"] for y in FIT_YEARS for g in load(y)})
    index = {t: i for i, t in enumerate(teams)}
    last = {}
    data = []
    for year in range(min(FIT_YEARS) - 1, max(FIT_YEARS) + 1):
        games = load(year)
        wins, played = defaultdict(float), defaultdict(float)
        for week in sorted({g["week"] for g in games}):
            for g in [g for g in games if g["week"] == week]:
                if year >= min(FIT_YEARS) and week <= 17:
                    wp = lambda t: (wins[t] + PRIOR_GAMES * last.get(t, 0.5)) / (played[t] + PRIOR_GAMES)
                    a, b = wp(g["home"]), wp(g["away"])
                    data.append((index[g["home"]], index[g["away"]], (a + b) / 2, min(a, b), g["when"] in ("thu", "sun", "mon"), RECENCY ** (max(FIT_YEARS) - year)))
            for g in [g for g in games if g["week"] == week]:
                for t, mine, theirs in ((g["home"], g["hp"], g["ap"]), (g["away"], g["ap"], g["hp"])):
                    played[t] += 1
                    wins[t] += 1 if mine > theirs else 0.5 if mine == theirs else 0
        last = {t: wins[t] / played[t] for t in played}
    return teams, data


def fit(teams, data):
    n = len(teams)
    home = np.array([d[0] for d in data]); away = np.array([d[1] for d in data])
    mean = np.array([d[2] for d in data]) - 0.5; low = np.array([d[3] for d in data]) - 0.5
    y = np.array([d[4] for d in data], dtype=float)
    w = np.array([d[5] for d in data])
    ridge = 8.0

    def loss(p):
        b0, w1, w2, brand = p[0], p[1], p[2], p[3:]
        z = b0 + w1 * mean + w2 * low + brand[home] + brand[away]
        prob = 1 / (1 + np.exp(-z))
        eps = 1e-12
        nll = -np.sum(w * (y * np.log(prob + eps) + (1 - y) * np.log(1 - prob + eps))) + ridge * np.sum(brand**2)
        grad_z = w * (prob - y)
        g = np.zeros_like(p)
        g[0] = grad_z.sum(); g[1] = (grad_z * mean).sum(); g[2] = (grad_z * low).sum()
        np.add.at(g, 3 + home, grad_z); np.add.at(g, 3 + away, grad_z)
        g[3:] += 2 * ridge * brand
        return nll, g

    p = minimize(loss, np.zeros(3 + n), jac=True, method="L-BFGS-B").x
    return p


def main():
    teams, data = rows()
    p = fit(teams, data)
    out = {
        "note": "fitted by scripts/fit_broadcast.py from the 2012-2025 schedules; the pick order and stakes bonus are set by hand",
        "priorGames": PRIOR_GAMES,
        "weights": {"meanWin": round(float(p[1]), 3), "minWin": round(float(p[2]), 3)},
        "brand": {t: round(float(p[3 + i]), 3) for i, t in enumerate(teams)},
        "capacity": capacities(),
    }
    json.dump(out, open(os.path.join(ROOT, "data", "nfl", "broadcast.json"), "w"), indent=1)
    top = sorted(out["brand"].items(), key=lambda kv: -kv[1])
    print("weights", out["weights"], "games", len(data))
    print("brand top", top[:8]); print("brand bottom", top[-6:])


main()
