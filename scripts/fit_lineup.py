"""
Offensive line and defense ratings (NFL, 2016 and later): how much each player on the field moves the plays, from the nflverse
participation lists that nfl_fetch.py writes (participation.json). The same ridge logistic as fit_qb.py and fit_player.py: a column
for each offense team-season, defense team-season and passer (a control), plus one for each lineman (on offense) or each defender,
switched on in every play he is on the field for. A player's effect is what is left once his team's usual lineup is in the team
columns, so it comes from the plays he missed and the lineups he joined.

Test bench: `LEAGUE=nfl python fit_lineup.py 2025 [--week 10]` fits before week 10 and scores the plays after (with the players
actually on the field) with and without the player columns, for several penalty ratios.
"""
import argparse
import json

import numpy as np
from scipy import sparse
from scipy.optimize import minimize

from playdata import DATA, RAW, load_games, scrimmage, skill_events

YEARS_BACK = 10
LINE = {"T", "G", "C", "OT", "OG", "OL"}
UNITS = {  # who is rated: the side of the ball, positions kept (None = everyone), and the questions he can move
    "line": {"side": 0, "positions": LINE, "skills": ["sack", "rushExplosive", "rushGain", "completion", "passExplosive", "passGain"]},
    "defense": {"side": 1, "positions": None, "skills": ["sack", "interception", "completion", "passExplosive", "passGain", "rushExplosive", "rushGain"]},
}
RATIOS = [4.0, 8.0, 16.0, 32.0]
# Defenders' penalty as a share of the team columns', from `python fit_lineup.py <year>` (fit before week 10, scored on the plays after,
# 2023-25): they move sacks, rush gains and a little big runs. Nothing else did, and the offensive line moved nothing consistently.
DEFENDER_RATIO = {"sack": 8.0, "rushGain": 8.0, "rushExplosive": 16.0}
KEEP, MINIMUM = 9, 200  # defenders listed per team, and the fewest snaps to be listed


def years_for(year: int) -> list:
    return [y for y in range(max(2016, year - YEARS_BACK), year + 1) if (RAW / str(y) / "participation.json").exists()]


def season_rows(year: int, before_week: int | None = None) -> tuple[list, dict]:
    """Every scrimmage play with its lineups: (offense, defense, home, passer, week, offense ids, defense ids, [(skill, happened)]); and id -> position."""
    file = json.loads((RAW / str(year) / "participation.json").read_text(encoding="utf-8"))
    who, rows = [p[0] for p in file["players"]], []
    positions = {p[0]: p[1] for p in file["players"]}
    for game in load_games(year):
        if before_week is not None and game["week"] >= before_week:
            continue
        lineups = file["games"].get(game["plays"][0]["gameId"]) if game["plays"] else None
        if not lineups:
            continue
        for play in game["plays"]:
            lineup = lineups.get(str(play["playNumber"]))
            snap = scrimmage(play) if lineup and play["offense"] else None
            if not snap:
                continue
            home = 0 if game["neutral"] else 1 if play["offense"] == play["home"] else -1
            rows.append((play["offense"], play["defense"], home, play.get("passer"), game["week"],
                         [who[i] for i in lineup[0]], [who[i] for i in lineup[1]], [(s, int(h)) for s, h in skill_events(play, snap)]))
    return rows, positions


def logistic_ridge(x, y, strength, free: int) -> np.ndarray:
    """Penalized logistic regression by L-BFGS (too many columns for Newton's method); the first `free` columns are not penalized."""
    strength = strength.copy()
    strength[:free] = 1e-6

    def loss(w):
        z = x @ w
        p = 1 / (1 + np.exp(-z))
        value = np.sum(np.logaddexp(0, z) - y * z) + 0.5 * np.sum(strength * w * w)
        return value, x.T @ (p - y) + strength * w

    return minimize(loss, np.zeros(x.shape[1]), jac=True, method="L-BFGS-B", options={"maxiter": 300, "gtol": 1e-4}).x


class Bench:
    def __init__(self, year: int, unit: str, before_week: int | None = None):
        self.unit, self.year, self.seasons, self.position = unit, year, {}, {}
        for y in years_for(year):
            self.seasons[y], seen = season_rows(y, before_week if y == year else None)
            self.position.update(seen)
        spec = UNITS[unit]
        self.team, self.player, self.passer = {}, {}, {}
        for y, rows in self.seasons.items():
            for off, de, _, qb, _, offense, defense, _ in rows:
                self.team.setdefault((y, off), len(self.team))
                self.team.setdefault((y, de), len(self.team))
                self.passer.setdefault(qb, len(self.passer))
                for who in self.rated(offense if spec["side"] == 0 else defense):
                    self.player.setdefault(who, len(self.player))

    def rated(self, ids):
        positions = UNITS[self.unit]["positions"]
        return [i for i in ids if positions is None or self.position.get(i) in positions]

    def matrix(self, skill: str, rows=None, fixed=None):
        """Design matrix of the plays asking this skill (all seasons, or `rows`), with the columns of `fixed` (a Bench) if given."""
        ref = fixed or self
        years = sorted(ref.seasons)
        t, q, p = len(ref.team), len(ref.passer), len(ref.player)
        base = len(years) + 1
        use_qb = skill in ("sack", "interception", "completion", "passExplosive", "passGain")
        side = UNITS[self.unit]["side"]
        r, c, v, y_, where = [], [], [], [], []
        n = 0
        for y in sorted(rows) if rows is not None else sorted(self.seasons):
            for off, de, home, qb, week, offense, defense, events in (rows[y] if rows is not None else self.seasons[y]):
                for s, happened in events:
                    if s != skill:
                        continue
                    cols = [(years.index(y) if y in years else len(years) - 1, 1.0), (len(years), float(home))]
                    if (y, off) in ref.team:
                        cols.append((base + ref.team[(y, off)], 1.0))
                    if (y, de) in ref.team:
                        cols.append((base + t + ref.team[(y, de)], 1.0))
                    if use_qb and qb in ref.passer:
                        cols.append((base + 2 * t + ref.passer[qb], 1.0))
                    for who in self.rated(offense if side == 0 else defense):
                        if who in ref.player:
                            cols.append((base + 2 * t + q + ref.player[who], 1.0))
                    for col, val in cols:
                        r.append(n); c.append(col); v.append(val)
                    y_.append(happened)
                    where.append((y, week))
                    n += 1
        x = sparse.csr_matrix((v, (r, c)), shape=(n, base + 2 * t + q + p))
        return x, np.array(y_, float), where, base, t, q


def strength(penalty, ratio, base, t, q, width):
    s = np.full(width, float(penalty))
    s[base + 2 * t + q:] = penalty * ratio
    return s


def holdout(year: int, week: int, unit: str, ratios) -> None:
    league = json.loads((DATA / f"league-{year}.json").read_text(encoding="utf-8"))
    train, full = Bench(year, unit, week), Bench(year, unit)
    later = {year: [row for row in full.seasons[year] if row[4] >= week]}
    print(f"{unit}, {year} from week {week}: log-loss on later plays (lower is better), by player penalty ratio")
    for skill in UNITS[unit]["skills"]:
        if skill not in league["penalty"]:
            continue
        x, y, _, base, t, q = train.matrix(skill)
        test_x, test_y, _, _, _, _ = full.matrix(skill, later, fixed=train)

        def score(w):
            z = test_x @ w
            return float(np.mean(np.logaddexp(0, z) - test_y * z))
        line = [f"{skill:14}"]
        for ratio in ratios:
            w = logistic_ridge(x, y, strength(league["penalty"][skill], ratio, base, t, q, x.shape[1]), base)
            line.append(f"r={ratio}: {score(w):.5f}")
        w = logistic_ridge(x, y, strength(league["penalty"][skill], 1e4, base, t, q, x.shape[1]), base)  # the players stay at zero
        line.append(f"no player: {score(w):.5f}")
        print("  " + "   ".join(line), flush=True)


def team_defenders(year: int, league: dict, before_week: int | None = None) -> tuple[dict, dict]:
    """
    Each team's most used defenders of the season so far, {team name: [{id, name, position, share, offense/defense: {skill: z}}]}, with
    `share` the part of the team's scrimmage snaps he was on the field for, and the replacement level (snap-weighted mean of the unlisted).
    z-scores are positive when good for the defense.
    """
    bench = Bench(year, "defense", before_week)
    scale, z = league["scale"], {who: {} for who in bench.player}
    bad_for_defense = {"rushGain", "rushExplosive"}  # more of these is worse for the defense
    for skill, ratio in DEFENDER_RATIO.items():
        x, y, _, base, t, q = bench.matrix(skill)
        w = logistic_ridge(x, y, strength(league["penalty"][skill], ratio, base, t, q, x.shape[1]), base)
        for who, i in bench.player.items():
            z[who][skill] = round((-1 if skill in bad_for_defense else 1) * float(w[base + 2 * t + q + i]) / scale[skill], 2)
    snaps, plays = {}, {}
    for off, de, _, _, _, _, defense, _ in bench.seasons[year]:
        plays[de] = plays.get(de, 0) + 1
        for who in defense:
            team = snaps.setdefault(de, {})
            team[who] = team.get(who, 0) + 1
    names = {}
    for y in bench.seasons:
        names.update({p[0]: p[2] for p in json.loads((RAW / str(y) / "participation.json").read_text(encoding="utf-8"))["players"]})
    teams, rest = {}, {s: [0.0, 0] for s in DEFENDER_RATIO}
    for name, counts in snaps.items():
        ranked = sorted(counts.items(), key=lambda kv: -kv[1])
        listed = [(who, n) for who, n in ranked if n >= MINIMUM and who in z][:KEEP]
        teams[name] = [{"id": who, "name": names.get(who) or who, "position": bench.position.get(who), "share": round(n / plays[name], 3), "defense": z[who]} for who, n in listed]
        for who, n in ranked[len(listed):]:
            if who in z:
                for s in DEFENDER_RATIO:
                    rest[s][0] += n * z[who][s]
                    rest[s][1] += n
    replacement = {s: round(total / max(n, 1), 2) for s, (total, n) in rest.items()}
    return teams, replacement


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("year", type=int)
    parser.add_argument("--week", type=int, default=10)
    parser.add_argument("--unit", choices=list(UNITS), nargs="*", default=list(UNITS))
    args = parser.parse_args()
    for unit in args.unit:
        holdout(args.year, args.week, unit, RATIOS)


if __name__ == "__main__":
    main()
