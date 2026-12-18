"""
Fits a model of the AP poll to the real weekly AP top 25s.

A team's poll score blends two things. Early in the season it is mostly roster
talent; as games are played the weight on talent falls (h / (h + games)) and the
team's results take over: win percentage, strength of schedule (opponents' win
percentage), scoring margin, wins over teams that were ranked, losses to teams
that were not, and how the latest game went. Last week's poll rank also counts,
because voters move teams slowly. The weights are fitted to the real polls with
a ranking likelihood (Plackett-Luce) and checked on the season the fit did not see.

src/season/rankings.ts does the same arithmetic; scripts/rankcheck.ts checks it.

Usage: python scripts/fit_ranking.py            (checks each season on the other, then writes data/ranking.json)
"""
import argparse
import json
from dataclasses import dataclass

import numpy as np
from scipy.optimize import minimize

from fit import talent_scores, team_list
from playdata import ROOT, raw

SEASONS = [2025, 2026]
POLL = "AP Top 25"
FIELD = ("hLog", "talent", "win", "sos", "winBySos", "margin", "previous", "fcsWinPct", "rankedWins", "badLosses", "lastMargin")
START = np.array([np.log(4.0), 1.0, 4.0, 2.0, 0.0, 1.0, 3.0, 0.3, 1.0, -1.0, 0.7])
TOP = 25
LAST_MARGIN_CAP = 3  # in tens of points


@dataclass
class Season:
    year: int
    talent: np.ndarray
    #  (week, home index, away index or -1 for FCS, home points, away points), in the order played
    games: list
    #  poll week -> the real top 25 as team indexes, best first
    polls: dict


def previous_score(rank: int) -> float:
    return (TOP + 1 - rank) / TOP


def load_year(year: int) -> Season:
    teams = [t for t in team_list(year) if t != "FCS"]
    index = {t: i for i, t in enumerate(teams)}
    talent = talent_scores(year, teams + ["FCS"])[:-1]
    games = sorted((g for g in raw(year, "games_regular.json") if g["completed"] and g["homePoints"] is not None),
                   key=lambda g: (g["week"], g["startDate"]))
    polls = {}
    for entry in raw(year, "rankings.json"):
        if entry["seasonType"] == "regular":
            for poll in entry["polls"]:
                if poll["poll"] == POLL:
                    polls[entry["week"]] = [index[r["school"]] for r in sorted(poll["ranks"], key=lambda r: r["rank"])]
    played = [(g["week"], index.get(g["homeTeam"], -1), index.get(g["awayTeam"], -1), g["homePoints"], g["awayPoints"])
              for g in games]
    return Season(year, talent, played, polls)


def features(season: Season, week: int, history: list) -> dict:
    """
    Everything the score needs for the poll published before `week`: games up to
    the week before. history[k] is the top 25 published before the games of week k + 1.
    """
    n = len(season.talent)
    count, wins, margin = np.zeros(n), np.zeros(n), np.zeros(n)
    ranked_wins, bad_losses, last = np.zeros(n), np.zeros(n), np.zeros(n)
    played = [g for g in season.games if g[0] < week]
    for _, home, away, home_points, away_points in played:
        for me, them, mine, theirs in ((home, away, home_points, away_points), (away, home, away_points, home_points)):
            if me < 0:
                continue
            count[me] += 1
            wins[me] += mine > theirs
            margin[me] += mine - theirs
    sos_sum, fcs_games = np.zeros(n), np.zeros(n)
    for game_week, home, away, home_points, away_points in played:
        before = set(history[game_week - 1]) if game_week - 1 < len(history) else set()
        for me, them, mine, theirs in ((home, away, home_points, away_points), (away, home, away_points, home_points)):
            if me < 0:
                continue
            if them < 0:
                fcs_games[me] += 1
            else:  # the opponent's record without its game against this team
                games = count[them] - 1
                sos_sum[me] += (wins[them] - (mine < 0)) / games if games > 0 else 0.5
            ranked_wins[me] += mine > theirs and them in before
            bad_losses[me] += mine < theirs and them not in before
            last[me] = np.clip((mine - theirs) / 10, -LAST_MARGIN_CAP, LAST_MARGIN_CAP)
    previous = np.zeros(n)
    for rank, team in enumerate(history[-1] if history else [], 1):
        previous[team] = previous_score(rank)
    return {"games": count, "win": wins / np.maximum(count, 1), "margin": margin / np.maximum(count, 1),
            "sosSum": sos_sum, "fcsGames": fcs_games, "rankedWins": ranked_wins, "badLosses": bad_losses,
            "last": last, "previous": previous, "talent": season.talent}


def scores(theta: np.ndarray, f: dict) -> np.ndarray:
    h = np.exp(theta[0])
    talent, win, sos_w, both, margin, prev, fcs, ranked, bad, lastm = theta[1:]
    fcs = float(np.clip(fcs, 0.0, 1.0))
    sos = np.where(f["games"] > 0, (f["sosSum"] + fcs * f["fcsGames"]) / np.maximum(f["games"], 1), 0.5) - 0.5
    played = h / (h + f["games"])  # weight on talent
    record = f["win"] - 0.5
    resume = (win * record + sos_w * sos + both * record * sos + margin * f["margin"] / 10
              + ranked * f["rankedWins"] + bad * f["badLosses"] + lastm * f["last"])
    return played * talent * f["talent"] + (1 - played) * resume + prev * f["previous"]


def log_likelihood(s: np.ndarray, top: list) -> float:
    """The chance of the real top 25 order when each next place goes to teams with probability ~ exp(score)."""
    total, remaining = 0.0, np.ones(len(s), bool)
    for i in top:
        total += s[i] - np.log(np.exp(s[remaining]).sum())
        remaining[i] = False
    return total


def teacher_forced(season: Season) -> list:
    """(features, real top 25) for each poll, with the real earlier polls as history."""
    weeks = sorted(season.polls)
    return [(features(season, w, [season.polls[k] for k in weeks if k < w]), season.polls[w]) for w in weeks]


def fit(sets: list) -> np.ndarray:
    loss = lambda theta: -sum(log_likelihood(scores(theta, f), top) for f, top in sets)
    bounds = [(None, None)] * len(START)
    return minimize(loss, START, method="L-BFGS-B", bounds=bounds, options={"maxiter": 500}).x


def free_run(theta: np.ndarray, season: Season) -> list:
    """Each poll made only from the results and the model's own earlier polls."""
    history = []
    for week in sorted(season.polls):
        order = list(np.argsort(-scores(theta, features(season, week, history))))
        history.append(order[:TOP])
    return history


def report(theta: np.ndarray, season: Season, sets: list, label: str) -> None:
    ll = np.mean([log_likelihood(scores(theta, f), top) for f, top in sets])
    weeks = sorted(season.polls)
    polls = free_run(theta, season)
    real = [season.polls[w] for w in weeks]
    overlap = [len(set(p) & set(r)) for p, r in zip(polls, real)]
    top10 = [len(set(p[:10]) & set(r[:10])) for p, r in zip(polls, real)]
    error = []
    for p, r in zip(polls, real):
        place = {t: k for k, t in enumerate(p)}
        error.append(np.mean([abs(place.get(t, 30) - k) for k, t in enumerate(r)]))
    print(f"{label}: log-likelihood per poll {ll:.1f}; free-running, {np.mean(overlap):.1f} of the real top 25 "
          f"(preseason {overlap[0]}, final {overlap[-1]}), top 10 {np.mean(top10):.1f}, mean rank error {np.mean(error):.1f}")


def describe(theta: np.ndarray) -> dict:
    values = dict(zip(FIELD, (float(v) for v in theta)))
    values["h"] = float(np.exp(theta[0]))
    values["fcsWinPct"] = float(np.clip(theta[7], 0, 1))
    return values


def main() -> None:
    argparse.ArgumentParser(description=__doc__).parse_args()
    seasons = {y: load_year(y) for y in SEASONS}
    sets = {y: teacher_forced(seasons[y]) for y in SEASONS}
    for train, test in ((2025, 2026), (2026, 2025)):
        theta = fit(sets[train])
        print(f"fitted on {train}:", {k: round(v, 2) for k, v in describe(theta).items() if k != "hLog"})
        report(theta, seasons[train], sets[train], f"  {train} (fitted)")
        report(theta, seasons[test], sets[test], f"  {test} (not seen)")
    theta = fit([s for y in SEASONS for s in sets[y]])
    print("fitted on both:", {k: round(v, 3) for k, v in describe(theta).items() if k != "hLog"})
    for y in SEASONS:
        report(theta, seasons[y], sets[y], f"  {y}")
    out = {"seasons": SEASONS, "poll": POLL, **{k: round(v, 4) for k, v in describe(theta).items() if k != "hLog"}}
    (ROOT / "data" / "ranking.json").write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    print("wrote data/ranking.json")


if __name__ == "__main__":
    main()
