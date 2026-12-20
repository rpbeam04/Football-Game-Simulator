"""
Quarterback ratings (NFL): how much better or worse each passer makes the pass plays of his team, in the same z-scores as
the team ratings. Needs the play files made by nfl_fetch.py, which name the passer of each pass play.

One ridge logistic fit over every season up to the target one, for each pass question the engine asks (sacks, interceptions,
completions, big gains). Each play has an offense team-season, a defense team-season and a quarterback, so a quarterback
who moves teams is told apart from his team's line and receivers. A quarterback carries over between seasons; his team's
effect does not. A passer with few plays stays near zero (the penalty on his column), which is what a rookie gets.

Usage: LEAGUE=nfl python scripts/fit_qb.py 2025 [--week 10]     prints the best and worst passers and checks the penalty
"""
import argparse
import json

import numpy as np
from scipy import sparse
from scipy.sparse.linalg import spsolve

from fit import BAD_FOR_OFFENSE
from playdata import DATA, RAW, load_games, scrimmage, skill_events

PASS_SKILLS = ["sack", "interception", "completion", "passExplosive", "passGain"]  # what the data is read for; see RATIO for what is rated
YEARS_BACK = 10
# The quarterback column's penalty as a share of the team columns', chosen with `python fit_qb.py <year>` on 2023-25 (fit before
# week 10, scored on the pass plays after). Big gains and yards per completion showed no quarterback effect there, so only these.
RATIO = {"sack": 0.5, "interception": 2.0, "completion": 1.0}


def available_years(year: int) -> list:
    return [y for y in range(year - YEARS_BACK, year + 1) if (RAW / str(y) / "passers.json").exists()]


def pass_rows(year: int, before_week: int | None = None) -> list:
    """(skill, offense, defense, home, passer, week, happened) for every pass question asked in the season."""
    rows = []
    for game in load_games(year):
        if before_week is not None and game["week"] >= before_week:
            continue
        for play in game["plays"]:
            passer = play.get("passer")
            snap = scrimmage(play) if passer else None
            if not snap or snap["action"] in ("rush",):
                continue
            home = 0 if game["neutral"] else 1 if play["offense"] == play["home"] else -1
            for skill, happened in skill_events(play, snap):
                if skill in PASS_SKILLS:
                    rows.append((skill, play["offense"], play["defense"], home, passer, game["week"], int(happened)))
    return rows


def ridge(x, y, strength, free: int) -> np.ndarray:
    """Newton's method for a logistic ridge; the first `free` columns are not penalized."""
    strength = strength.copy()
    strength[:free] = 1e-6
    w = np.zeros(x.shape[1])
    for _ in range(30):
        p = 1 / (1 + np.exp(-(x @ w)))
        gradient = x.T @ (y - p) - strength * w
        hessian = (x.T @ x.multiply((p * (1 - p))[:, None]) + sparse.diags(strength)).tocsc()
        step = spsolve(hessian, gradient)
        w += step
        if np.abs(step).max() < 1e-6:
            break
    return w


class Data:
    """The rows of every season up to `year` (the last one only before `before_week`), indexed for the design matrix."""

    def __init__(self, year: int, before_week: int | None = None):
        self.year = year
        self.seasons = {}
        for y in available_years(year):
            self.seasons[y] = pass_rows(y, before_week if y == year else None)
        self.names = {}
        for y in self.seasons:
            self.names.update(json.loads((RAW / str(y) / "passers.json").read_text(encoding="utf-8")))
        self.team_index, self.qb_index = {}, {}
        for y, rows in self.seasons.items():
            for _, off, de, _, qb, _, _ in rows:
                self.team_index.setdefault((y, off), len(self.team_index))
                self.team_index.setdefault((y, de), len(self.team_index))
                self.qb_index.setdefault(qb, len(self.qb_index))

    def matrix(self, skill: str, seasons=None):
        """Columns: a free intercept per season, home, offense and defense team-seasons, quarterbacks. Returns x, y, weeks."""
        years = sorted(self.seasons)
        teams, qbs = len(self.team_index), len(self.qb_index)
        entries, targets, weeks = [], [], []
        for y in (seasons or years):
            for s, off, de, home, qb, week, happened in self.seasons[y]:
                if s == skill:
                    entries.append((years.index(y), home, self.team_index[(y, off)], self.team_index[(y, de)], self.qb_index[qb]))
                    targets.append(happened)
                    weeks.append((y, week))
        e = np.array(entries, dtype=np.int64).reshape(-1, 5)
        n, k = len(e), len(years)
        base = k + 1
        cols = np.stack([e[:, 0], np.full(n, k), base + e[:, 2], base + teams + e[:, 3], base + 2 * teams + e[:, 4]], 1)
        values = np.stack([np.ones(n), e[:, 1], np.ones(n), np.ones(n), np.ones(n)], 1)
        x = sparse.csr_matrix((values.ravel(), (np.repeat(np.arange(n), 5), cols.ravel())), shape=(n, base + 2 * teams + qbs))
        return x, np.array(targets, float), weeks, base, teams

    def strength(self, penalty: float, ratio: float, base: int, teams: int, width: int) -> np.ndarray:
        strength = np.full(width, float(penalty))
        strength[base + 2 * teams:] = penalty * ratio
        return strength


def fit_effects(year: int, penalties: dict, before_week: int | None = None, data: Data | None = None) -> dict:
    """qb id -> {skill: log-odds effect on the event}, for the quarterbacks who threw in the data."""
    data = data or Data(year, before_week)
    effects = {qb: {} for qb in data.qb_index}
    for skill, ratio in RATIO.items():
        x, y, _, base, teams = data.matrix(skill)
        w = ridge(x, y, data.strength(penalties[skill], ratio, base, teams, x.shape[1]), base)
        for qb, i in data.qb_index.items():
            effects[qb][skill] = float(w[base + 2 * teams + i])
    return effects


def to_z(effects: dict, scale: dict) -> dict:
    """Log-odds to z-scores, positive always good for the offense."""
    return {qb: {s: round((-1 if s in BAD_FOR_OFFENSE else 1) * v / scale[s], 2) for s, v in e.items()} for qb, e in effects.items()}


def team_quarterbacks(year: int, league: dict, before_week: int | None = None, keep: int = 3, minimum: int = 20) -> tuple[dict, dict]:
    """
    Each team's passers of the season so far, the most used first: {team name: [{id, name, plays, offense: {skill: z}}]}, and the
    average rating of the passers behind a team's first choice (the league's replacement level, as the same z-scores).
    """
    data = Data(year, before_week)
    z = to_z(fit_effects(year, league["penalty"], before_week, data), league["scale"])
    used = {}
    for skill, off, _, _, qb, _, _ in data.seasons[year]:
        if skill == "sack":  # one row per dropback
            team = used.setdefault(off, {})
            team[qb] = team.get(qb, 0) + 1
    teams, backups = {}, []
    for name, counts in used.items():
        ranked = sorted(counts.items(), key=lambda kv: -kv[1])
        teams[name] = [{"id": qb, "name": data.names[qb], "plays": n, "offense": {s: z[qb][s] for s in RATIO}}
                       for qb, n in ranked if n >= minimum][:keep]
        backups += [e["offense"] for e in teams[name][1:]]
    replacement = {s: round(float(np.mean([b[s] for b in backups])), 2) if backups else 0.0 for s in RATIO}
    return teams, replacement


def holdout(year: int, week: int, ratios) -> None:
    """Fit on everything before `week` of `year`; score the pass questions from `week` on with and without the passer's effect."""
    league = json.loads((DATA / f"league-{year}.json").read_text(encoding="utf-8"))
    train, full = Data(year, week), Data(year)  # full only supplies the later plays
    print(f"{year} from week {week}: log-loss on later pass plays (lower is better), by quarterback penalty ratio")
    for skill in PASS_SKILLS:
        x, y, _, base, teams = train.matrix(skill)
        line = [f"{skill:14}"]
        for ratio in ratios:
            w = ridge(x, y, train.strength(league["penalty"][skill], ratio, base, teams, x.shape[1]), base)
            team_part = {k: w[base + i] for k, i in train.team_index.items()}
            def score(use_qb):
                loss, count = 0.0, 0
                for s, off, de, home, qb, wk, happened in full.seasons[year]:
                    if s != skill or wk < week:
                        continue
                    z = w[sorted(train.seasons).index(year)] + w[len(train.seasons)] * home
                    z += team_part.get((year, off), 0.0) + team_part.get((year, de), 0.0)
                    z += w[base + 2 * teams + train.qb_index[qb]] if use_qb and qb in train.qb_index else 0.0
                    p = 1 / (1 + np.exp(-z))
                    loss -= happened * np.log(p) + (1 - happened) * np.log(1 - p)
                    count += 1
                return loss / count
            line.append(f"r={ratio}: {score(True):.5f}")
        w = ridge(x, y, train.strength(league["penalty"][skill], 1e4, base, teams, x.shape[1]), base)  # the quarterback column stays at zero
        team_part = {k: w[base + i] for k, i in train.team_index.items()}
        line.append(f"no qb: {score(False):.5f}")
        print("  " + "   ".join(line))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("year", type=int)
    parser.add_argument("--week", type=int, default=10)
    args = parser.parse_args()
    holdout(args.year, args.week, [0.5, 1.0, 2.0, 4.0])


if __name__ == "__main__":
    main()
