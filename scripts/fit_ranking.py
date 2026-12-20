"""
Fits a model of the AP poll to the real weekly AP top 25s.

A team's poll score blends two things. Early in the season it is mostly roster
talent; as games are played the weight on talent falls (h / (h + games)) and the
team's results take over: win percentage, strength of schedule (opponents' roster
talent, so a weak conference counts against a team), scoring margin, wins over teams that were ranked, losses to teams
that were not, and how the latest game went. Last week's poll rank also counts,
because voters move teams slowly. The weights are fitted to the real polls with
a ranking likelihood (Plackett-Luce) and checked on the season the fit did not see.

The preseason poll is fitted on its own: roster talent, where the team finished last season
(the final AP poll of the year before) and how much of last season's usage returns, three weights.

Two conference terms (SEC, Big 12) are added to every later poll. Roster talent and schedule strength still ranked
SEC teams too high and Big 12 teams too low next to the real AP. The terms have the same sign in every season
of 2022-26 when it is left out of the fit, and they cut the gap in Big 12 top-25 places from 25% too few to 3%. Talent alone misplaced teams that had earned
their ranking the year before, and put far too many SEC and too few Big 12 teams in the top 25.

src/season/rankings.ts does the same arithmetic; scripts/rankcheck.ts checks it.

Usage: python scripts/fit_ranking.py            (checks each season with the fit made on the others, then writes data/ranking.json)
"""
import argparse
import json
from dataclasses import dataclass

import numpy as np
from scipy.optimize import minimize

from fit import talent_scores, team_list
from playdata import ROOT, raw

SEASONS = [2022, 2023, 2024, 2025, 2026]
POLL = "AP Top 25"
CONFERENCES = ("SEC", "Big 12")  # conference names as CFBD gives them
FIELD = ("hLog", "talent", "win", "schedule", "margin", "previous", "fcsTalent", "rankedWins", "badLosses", "lastMargin", "champion", "lossesSq")
START = np.array([np.log(4.0), 1.0, 4.0, 1.0, 1.0, 3.0, -2.0, 1.0, -1.0, 0.7, 0.0, 0.0] + [0.0] * len(CONFERENCES))
PRESEASON = ("preTalent", "carry", "returning")
PRESEASON_START = np.array([2.0, 3.0, 0.0])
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
    #  last season's final AP poll as previous_score values (0 for teams that were not in it)
    prior: np.ndarray
    #  1 where the team is in CONFERENCES[k]: teams x len(CONFERENCES)
    conference: np.ndarray
    #  share of last season's usage that returns, minus the FBS average (0 for a team CFBD has no figure for)
    returning: np.ndarray
    #  (week, team index) of each conference championship game's winner
    champions: list


def previous_score(rank: int) -> float:
    return (TOP + 1 - rank) / TOP


def last_final(year: int, index: dict) -> np.ndarray:
    """Where each team finished in the final AP poll of the season before `year`."""
    prior = np.zeros(len(index))
    entries = [e for e in raw(year - 1, "rankings.json") if any(p["poll"] == POLL for p in e["polls"])]
    final = max(entries, key=lambda e: (e["seasonType"] == "postseason", e["week"]))
    for poll in final["polls"]:
        if poll["poll"] == POLL:
            for r in poll["ranks"]:
                if r["school"] in index:
                    prior[index[r["school"]]] = previous_score(r["rank"])
    return prior


def returning_usage(year: int, teams: list) -> np.ndarray:
    """Share of the team's usage that returns this season, as a difference from the FBS average."""
    share = {t["team"]: t["usage"] for t in raw(year, "returning.json") if t["usage"] is not None}
    mean = np.mean([share[t] for t in teams if t in share])
    return np.array([share[t] - mean if t in share else 0.0 for t in teams])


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
    member = {t["school"]: t["conference"] for t in raw(year, "teams.json")}
    conference = np.array([[member.get(t) == c for c in CONFERENCES] for t in teams], float)
    champions = [(g["week"], index[g["homeTeam"] if g["homePoints"] > g["awayPoints"] else g["awayTeam"]]) for g in games
                 if g["week"] >= 14 and (g["notes"] or "").endswith("Championship")
                 and (g["homeTeam"] if g["homePoints"] > g["awayPoints"] else g["awayTeam"]) in index]
    return Season(year, talent, played, polls, last_final(year, index), conference, returning_usage(year, teams), champions)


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
    talent_sum, fcs_games = np.zeros(n), np.zeros(n)
    for game_week, home, away, home_points, away_points in played:
        before = set(history[game_week - 1]) if game_week - 1 < len(history) else set()
        for me, them, mine, theirs in ((home, away, home_points, away_points), (away, home, away_points, home_points)):
            if me < 0:
                continue
            if them < 0:
                fcs_games[me] += 1
            else:
                talent_sum[me] += season.talent[them]
            ranked_wins[me] += mine > theirs and them in before
            bad_losses[me] += mine < theirs and them not in before
            last[me] = np.clip((mine - theirs) / 10, -LAST_MARGIN_CAP, LAST_MARGIN_CAP)
    champion = np.zeros(n)
    for champion_week, team in season.champions:
        if champion_week < week:
            champion[team] = 1.0
    previous = np.zeros(n)
    for rank, team in enumerate(history[-1] if history else [], 1):
        previous[team] = previous_score(rank)
    return {"games": count, "win": wins / np.maximum(count, 1), "margin": margin / np.maximum(count, 1),
            "talentSum": talent_sum, "fcsGames": fcs_games, "rankedWins": ranked_wins, "badLosses": bad_losses,
            "losses": count - wins, "last": last, "previous": previous, "champion": champion, "talent": season.talent, "conference": season.conference}


def scores(theta: np.ndarray, f: dict) -> np.ndarray:
    h = np.exp(theta[0])
    talent, win, schedule_w, margin, prev, fcs, ranked, bad, lastm, champion, loss_sq = theta[1:12]
    played = h / (h + f["games"])  # weight on talent
    # average opponent talent; an FCS opponent counts as `fcs`
    schedule = np.where(f["games"] > 0, (f["talentSum"] + fcs * f["fcsGames"]) / np.maximum(f["games"], 1), 0.0)
    resume = (win * (f["win"] - 0.5) + schedule_w * schedule + margin * f["margin"] / 10
              + ranked * f["rankedWins"] + bad * f["badLosses"] + lastm * f["last"] + loss_sq * f["losses"] ** 2)
    return played * talent * f["talent"] + (1 - played) * resume + prev * f["previous"] + champion * f["champion"] + f["conference"] @ theta[12:]


def preseason_scores(pre: np.ndarray, season: Season) -> np.ndarray:
    return pre[0] * season.talent + pre[1] * season.prior + pre[2] * season.returning


def log_likelihood(s: np.ndarray, top: list) -> float:
    """The chance of the real top 25 order when each next place goes to teams with probability ~ exp(score)."""
    total, remaining = 0.0, np.ones(len(s), bool)
    for i in top:
        total += s[i] - np.log(np.exp(s[remaining]).sum())
        remaining[i] = False
    return total


def teacher_forced(season: Season) -> list:
    """(features, real top 25) for each poll after the preseason one, with the real earlier polls as history."""
    weeks = sorted(season.polls)
    return [(features(season, w, [season.polls[k] for k in weeks if k < w]), season.polls[w]) for w in weeks[1:]]


def fit_preseason(seasons: list) -> np.ndarray:
    first = lambda s: s.polls[min(s.polls)]
    loss = lambda pre: -sum(log_likelihood(preseason_scores(pre, s), first(s)) for s in seasons)
    return minimize(loss, PRESEASON_START, method="L-BFGS-B").x


def fit(sets: list) -> np.ndarray:
    loss = lambda theta: -sum(log_likelihood(scores(theta, f), top) for f, top in sets)
    bounds = [(None, None)] * len(START)
    return minimize(loss, START, method="L-BFGS-B", bounds=bounds, options={"maxiter": 500}).x


def free_run(theta: np.ndarray, pre: np.ndarray, season: Season) -> list:
    """Each poll made only from the results and the model's own earlier polls."""
    history = []
    for week in sorted(season.polls):
        s = preseason_scores(pre, season) if not history else scores(theta, features(season, week, history))
        order = list(np.argsort(-s))
        history.append(order[:TOP])
    return history


def report(theta: np.ndarray, pre: np.ndarray, season: Season, sets: list, label: str) -> None:
    ll = np.mean([log_likelihood(scores(theta, f), top) for f, top in sets])
    weeks = sorted(season.polls)
    polls = free_run(theta, pre, season)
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
    values["conference"] = {c: round(float(v), 4) for c, v in zip(CONFERENCES, theta[len(FIELD):])}
    return values


def main() -> None:
    argparse.ArgumentParser(description=__doc__).parse_args()
    seasons = {y: load_year(y) for y in SEASONS}
    sets = {y: teacher_forced(seasons[y]) for y in SEASONS}
    for held in SEASONS:
        train = [y for y in SEASONS if y != held]
        theta, pre = fit([s for y in train for s in sets[y]]), fit_preseason([seasons[y] for y in train])
        report(theta, pre, seasons[held], sets[held], f"  {held} (fitted on the other seasons)")
    theta, pre = fit([s for y in SEASONS for s in sets[y]]), fit_preseason(list(seasons.values()))
    values = describe(theta)
    print("fitted on all:", {k: (v if k == "conference" else round(v, 3)) for k, v in values.items() if k != "hLog"},
          dict(zip(PRESEASON, np.round(pre, 3))))
    for y in SEASONS:
        report(theta, pre, seasons[y], sets[y], f"  {y}")
    out = {"seasons": SEASONS, "poll": POLL,
           **{k: (v if k == "conference" else round(v, 4)) for k, v in values.items() if k != "hLog"},
           **{k: round(float(v), 4) for k, v in zip(PRESEASON, pre)}}
    (ROOT / "data" / "ranking.json").write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    print("wrote data/ranking.json")


if __name__ == "__main__":
    main()
