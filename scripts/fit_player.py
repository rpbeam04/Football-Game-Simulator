"""
Rusher and receiver ratings (NFL), the way fit_qb.py rates passers: one ridge logistic fit over the seasons up to the target one,
with a column for each offense team-season, defense team-season and player (and, for receivers, the passer, so a catch is not
credited to the man who threw it). Needs the play files made by nfl_fetch.py (`rusher` on runs, `target` on passes).

This file is the test bench: `python fit_player.py 2025 [--week 10]` fits before week 10 and scores the plays after with and without
the player column, for several penalty ratios. A column that does not beat "no player" on later plays is not worth rating.
"""
import argparse
import json

import numpy as np
from scipy import sparse

from fit_qb import ridge
from playdata import DATA, RAW, load_games, scrimmage, skill_events

YEARS_BACK = 10
RATIOS = [0.1, 0.25, 0.5, 1.0]
# Receivers' penalty as a share of the team columns', chosen by `python fit_player.py <year>` (fit before week 10, scored on the plays
# after, 2023-25): a receiver moves completions and gains, not interceptions. Rushers moved nothing on later plays, so they are not rated.
RECEIVER_RATIO = {"completion": 0.25, "passExplosive": 0.25, "passGain": 0.25}
KEEP, MINIMUM = 5, 20  # receivers listed per team, and the fewest targets to be listed
GROUPS = {  # who is rated: the play key, the questions the player can move, whether the passer is a control column
    "rusher": {"key": "rusher", "skills": ["rushExplosive", "rushGain", "fumble"], "passer": False},
    "target": {"key": "target", "skills": ["completion", "passExplosive", "passGain", "interception"], "passer": True},
}


def years_for(year: int) -> list:
    return [y for y in range(year - YEARS_BACK, year + 1) if (RAW / str(y) / "carriers.json").exists()]


def rows_of(year: int, group: str, before_week: int | None = None) -> list:
    """(skill, offense, defense, home, passer, player, week, happened) for each question a rated player was in."""
    key, rows = GROUPS[group]["key"], []
    for game in load_games(year):
        if before_week is not None and game["week"] >= before_week:
            continue
        for play in game["plays"]:
            player = play.get(key)
            snap = scrimmage(play) if player else None
            if not snap:
                continue
            home = 0 if game["neutral"] else 1 if play["offense"] == play["home"] else -1
            for skill, happened in skill_events(play, snap):
                if skill in GROUPS[group]["skills"]:
                    rows.append((skill, play["offense"], play["defense"], home, play.get("passer"), player, game["week"], int(happened)))
    return rows


class Bench:
    def __init__(self, year: int, group: str, before_week: int | None = None):
        self.group, self.year = group, year
        self.seasons = {y: rows_of(y, group, before_week if y == year else None) for y in years_for(year)}
        self.team, self.player, self.passer = {}, {}, {}
        for y, rows in self.seasons.items():
            for _, off, de, _, qb, who, _, _ in rows:
                self.team.setdefault((y, off), len(self.team))
                self.team.setdefault((y, de), len(self.team))
                self.player.setdefault(who, len(self.player))
                self.passer.setdefault(qb, len(self.passer))

    def matrix(self, skill: str):
        years = sorted(self.seasons)
        t, p, q = len(self.team), len(self.player), len(self.passer)
        entries, targets, where = [], [], []
        for y in years:
            for s, off, de, home, qb, who, week, happened in self.seasons[y]:
                if s == skill:
                    entries.append((years.index(y), home, self.team[(y, off)], self.team[(y, de)], self.passer[qb], self.player[who]))
                    targets.append(happened)
                    where.append((y, week))
        e = np.array(entries, dtype=np.int64).reshape(-1, 6)
        n, k = len(e), len(years)
        use_qb = GROUPS[self.group]["passer"]
        base = k + 1
        cols = np.stack([e[:, 0], np.full(n, k), base + e[:, 2], base + t + e[:, 3], base + 2 * t + e[:, 4], base + 2 * t + q + e[:, 5]], 1)
        values = np.stack([np.ones(n), e[:, 1], np.ones(n), np.ones(n), np.ones(n) * use_qb, np.ones(n)], 1)
        x = sparse.csr_matrix((values.ravel(), (np.repeat(np.arange(n), 6), cols.ravel())), shape=(n, base + 2 * t + q + p))
        return x, np.array(targets, float), where, base, t, q

    def strength(self, penalty, ratio, base, t, q, width):
        s = np.full(width, float(penalty))
        s[base + 2 * t + q:] = penalty * ratio
        return s


def holdout(year: int, week: int, group: str, ratios) -> None:
    league = json.loads((DATA / f"league-{year}.json").read_text(encoding="utf-8"))
    train, full = Bench(year, group, week), Bench(year, group)
    print(f"{group}s, {year} from week {week}: log-loss on later plays (lower is better), by player penalty ratio")
    for skill in GROUPS[group]["skills"]:
        if skill not in league["penalty"]:
            continue
        x, y, _, base, t, q = train.matrix(skill)
        line = [f"{skill:14}"]

        def score(w, use_player):
            loss, count, years = 0.0, 0, sorted(train.seasons)
            for s, off, de, home, qb, who, wk, happened in full.seasons[year]:
                if s != skill or wk < week:
                    continue
                z = w[years.index(year)] + w[len(years)] * home
                z += w[base + train.team[(year, off)]] if (year, off) in train.team else 0.0
                z += w[base + t + train.team[(year, de)]] if (year, de) in train.team else 0.0
                if GROUPS[group]["passer"] and qb in train.passer:
                    z += w[base + 2 * t + train.passer[qb]]
                if use_player and who in train.player:
                    z += w[base + 2 * t + q + train.player[who]]
                p = 1 / (1 + np.exp(-z))
                loss -= happened * np.log(p) + (1 - happened) * np.log(1 - p)
                count += 1
            return loss / count
        for ratio in ratios:
            w = ridge(x, y, train.strength(league["penalty"][skill], ratio, base, t, q, x.shape[1]), base)
            line.append(f"r={ratio}: {score(w, True):.5f}")
        w = ridge(x, y, train.strength(league["penalty"][skill], 1e4, base, t, q, x.shape[1]), base)
        line.append(f"no player: {score(w, False):.5f}")
        print("  " + "   ".join(line))


def team_receivers(year: int, league: dict, before_week: int | None = None) -> tuple[dict, dict]:
    """
    Each team's most targeted receivers of the season so far, {team name: [{id, name, position, share, offense: {skill: z}}]}, with
    `share` the part of the team's targets he took, and the replacement level (the target-weighted mean of everyone not listed).
    """
    bench = Bench(year, "target", before_week)
    scale = league["scale"]
    z = {who: {} for who in bench.player}
    for skill, ratio in RECEIVER_RATIO.items():
        x, y, _, base, t, q = bench.matrix(skill)
        w = ridge(x, y, bench.strength(league["penalty"][skill], ratio, base, t, q, x.shape[1]), base)
        for who, i in bench.player.items():
            z[who][skill] = round(float(w[base + 2 * t + q + i]) / scale[skill], 2)
    names = {}
    for y in bench.seasons:
        names.update(json.loads((RAW / str(y) / "carriers.json").read_text(encoding="utf-8")))
    counts = {}
    for skill, off, _, _, _, who, _, _ in bench.seasons[year]:
        if skill == "completion":  # one row per pass at a target
            team = counts.setdefault(off, {})
            team[who] = team.get(who, 0) + 1
    teams, rest = {}, {s: [0.0, 0] for s in RECEIVER_RATIO}
    for name, team in counts.items():
        total, ranked = sum(team.values()), sorted(team.items(), key=lambda kv: -kv[1])
        listed = [(who, n) for who, n in ranked if n >= MINIMUM][:KEEP]
        teams[name] = [{"id": who, "name": names[who]["name"], "position": names[who]["position"], "share": round(n / total, 3),
                        "offense": z[who]} for who, n in listed]
        for who, n in ranked[len(listed):]:
            for s in RECEIVER_RATIO:
                rest[s][0] += n * z[who][s]
                rest[s][1] += n
    replacement = {s: round(total / max(n, 1), 2) for s, (total, n) in rest.items()}
    return teams, replacement


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("year", type=int)
    parser.add_argument("--week", type=int, default=10)
    args = parser.parse_args()
    for group in GROUPS:
        holdout(args.year, args.week, group, RATIOS)


if __name__ == "__main__":
    main()
