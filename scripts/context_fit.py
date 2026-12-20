"""
Fits how the down, the distance to go and the field position change what a run or pass does, and writes
data/context.json. The engine adds these log-odds to every play question (outcomes.ts), on top of the team ratings.

Each question (sack, interception, completion, explosive and ordinary gains, fumble) is modeled as

    log-odds = average + effect of (down, distance) + effect of (yards to goal)

by logistic regression on the pooled play-by-play of several recent seasons. A question about a long gain can only be
read from plays that had room for it (a 12-yard run needs 12 yards to the goal line), so the zone effects of those
questions stop there. Inside that distance the goal line caps every gain, and what the real plays show is how often the
offense scored; one shift per spot on the field is chosen so that the model scores just as often.

Needs the cached play-by-play of each year (cfbd_fetch.py --weeks ...). No API calls.

Usage: python scripts/context_fit.py [years...] [--out name]     (default 2021 2024 2025 2026, NFL 2023-2026; league rates come from the last)
"""
import json
import sys
from collections import defaultdict

import numpy as np
from scipy import sparse

from fit import logistic_ridge
from playdata import DATA, NFL, FIELD_GOAL, PUNT, ROOT, load_games, scrimmage

# Upper bounds, inclusive. Must match src/engine/context.ts
DISTANCES = [1, 3, 6, 10, 15, 99]
ZONES = [3, 7, 11, 20, 30, 40, 50, 60, 70, 80, 90, 99]
REFERENCE = (0, 3, 6)  # down 1, distance 7-10, yards to goal 41-50: effects are measured from here (down index, distance, zone)

# Gains of at least this many yards, and how much room the goal line must leave to see them
RUSH_EXPLOSIVE, RUSH_GAIN, PASS_EXPLOSIVE, PASS_GAIN = 12, 4, 20, 8
PENALTY = 3.0  # ridge strength: a cell with few plays stays near the average

SKILLS = ["sack", "interception", "completion", "passExplosive", "passGain", "rushExplosive", "rushGain", "fumble"]
RUSH_TIERS, PASS_TIERS = ("rushExplosive", "rushGain"), ("passExplosive", "passGain")
GOAL_RUSH, GOAL_PASS = 11, 19  # spots (yards to goal) at which the goal line caps the tiers and a shift is fitted per spot


def bucket(value, bounds):
    return next((i for i, upper in enumerate(bounds) if value <= upper), len(bounds) - 1)


def events(play, snap):
    """(skill, happened) for each question this snap answers. Like playdata.skill_events but with room judged per question."""
    action, yards, to_goal = snap["action"], snap["yards"], play["yardsToGoal"]
    if action == "rush":
        if to_goal >= RUSH_EXPLOSIVE:
            yield "rushExplosive", yards >= RUSH_EXPLOSIVE
            if yards < RUSH_EXPLOSIVE:
                yield "rushGain", yards >= RUSH_GAIN
    else:
        yield "sack", action == "sack"
        if action != "sack":
            yield "interception", action == "interception"
        if action in ("completion", "incompletion"):
            yield "completion", action == "completion"
        if action == "completion" and to_goal >= PASS_EXPLOSIVE:
            yield "passExplosive", yards >= PASS_EXPLOSIVE
            if yards < PASS_EXPLOSIVE:
                yield "passGain", yards >= PASS_GAIN
    if action in ("rush", "completion", "sack"):
        yield "fumble", snap["fumbleLost"]


def collect(years):
    """Per question: arrays of (cell, zone, happened); and every snap as (down, distance bucket, zone, spot, action, yards)."""
    rows = defaultdict(list)
    snaps = []
    for year in years:
        for game in load_games(year):
            for play in game["plays"]:
                snap = scrimmage(play)
                if not snap or not 1 <= play["down"] <= 4 or play["yardsToGoal"] < 1:
                    continue
                cell = (play["down"] - 1) * len(DISTANCES) + bucket(play["distance"], DISTANCES)
                zone = bucket(play["yardsToGoal"], ZONES)
                for skill, happened in events(play, snap):
                    rows[skill].append((cell, zone, happened, year))
                snaps.append((play["down"], bucket(play["distance"], DISTANCES), zone, play["yardsToGoal"], snap["action"], snap["yards"]))
    return {s: np.array(v, dtype=np.int64).T for s, v in rows.items()}, snaps


def design(cell, zone):
    """Columns: average, then one per (down, distance) cell and per zone, leaving out the reference of each."""
    cells, zones = 4 * len(DISTANCES), len(ZONES)
    ref_cell = REFERENCE[0] * len(DISTANCES) + REFERENCE[1]
    n = len(cell)
    columns = [np.zeros(n, int), 1 + cell, 1 + cells + zone]
    x = sparse.csr_matrix((np.ones(3 * n), (np.tile(np.arange(n), 3), np.concatenate(columns))), shape=(n, 1 + cells + zones)).tolil()
    x[:, 1 + ref_cell] = 0
    x[:, 1 + cells + REFERENCE[2]] = 0
    return x.tocsr(), ref_cell


def sigmoid(z):
    return 1 / (1 + np.exp(-z))


def logit(p):
    p = np.clip(p, 1e-4, 1 - 1e-4)
    return np.log(p / (1 - p))


def fit_skill(cell, zone, happened, current, rate):
    x, ref_cell = design(cell, zone)
    cells = 4 * len(DISTANCES)
    w = logistic_ridge(x, happened.astype(float), PENALTY, free=1)
    cell_effect, zone_effect = w[1:1 + cells].copy(), w[1 + cells:].copy()
    cell_effect[ref_cell] = 0
    zone_effect[REFERENCE[2]] = 0
    # the engine starts from the league rate of the newest season: shift until, over that season's plays, the model
    # makes the question happen as often as it really did
    eff = cell_effect[cell] + zone_effect[zone]
    base = logit(rate)
    target = happened[current].mean()
    low, high = -2.0, 2.0
    for _ in range(60):
        mid = (low + high) / 2
        if sigmoid(base + eff[current] + mid).mean() > target:
            high = mid
        else:
            low = mid
    return cell_effect, zone_effect, (low + high) / 2, len(happened)


def reach(table, y, grid=4001):
    """Chance that a gain drawn from this quantile table (as outcomes.ts rounds it) is at least y yards."""
    u = np.linspace(0, 1, grid) * (len(table) - 1)
    low = np.floor(u).astype(int)
    high = np.minimum(low + 1, len(table) - 1)
    values = np.asarray(table)[low] + (np.asarray(table)[high] - np.asarray(table)[low]) * (u - low)
    return float(np.mean(np.floor(values + 0.5) >= y))


def goal_shifts(league, fits, snaps):
    """One log-odds shift on the gain questions for each spot near the goal line, so that the model scores as often as real teams."""
    rates, yards = league["rates"], league["yards"]

    def effect(skill, cell, zone):
        c, z, base, _ = fits[skill]
        return c[cell] + z[zone] + base

    def tiers(prefix, y, delta, cell, zone):
        explosive, gain = (f"{prefix}Explosive", f"{prefix}Gain")
        # these two zone effects were never seen below their room: use the zone where they were last measured
        z_e = max(zone, bucket(RUSH_EXPLOSIVE if prefix == "rush" else PASS_EXPLOSIVE, ZONES))
        pe = sigmoid(logit(rates[explosive]) + effect(explosive, cell, z_e) + delta)
        pg = sigmoid(logit(rates[gain]) + effect(gain, cell, z_e) + delta)
        return pe * reach(yards[f"{prefix}Explosive"], y) + (1 - pe) * (pg * reach(yards[f"{prefix}Gain"], y) + (1 - pg) * reach(yards[f"{prefix}Short"], y))

    out = {"rush": [], "pass": []}
    for kind, limit in (("rush", GOAL_RUSH), ("pass", GOAL_PASS)):
        for y in range(1, limit + 1):
            rows = [s for s in snaps if s[3] == y and (s[4] == "rush") == (kind == "rush")]
            if len(rows) < 30:
                out[kind].append(0.0)
                continue
            actual = np.mean([r[5] >= y and r[4] in ("rush", "completion") for r in rows])
            cells = np.array([(r[0] - 1) * len(DISTANCES) + r[1] for r in rows])
            zones = np.array([r[2] for r in rows])

            def modeled(delta):
                total = 0.0
                for cell, zone in set(zip(cells.tolist(), zones.tolist())):
                    count = int(np.sum((cells == cell) & (zones == zone)))
                    p = tiers(kind, y, delta, cell, zone)
                    if kind == "pass":
                        keep = (1 - sigmoid(logit(rates["sack"]) + effect("sack", cell, zone))) \
                            * (1 - sigmoid(logit(rates["interception"]) + effect("interception", cell, zone))) \
                            * sigmoid(logit(rates["completion"]) + effect("completion", cell, zone))
                        p *= keep
                    total += count * p
                return total / len(rows)

            low, high = -3.0, 3.0
            for _ in range(40):
                mid = (low + high) / 2
                if modeled(mid) < actual:
                    low = mid
                else:
                    high = mid
            out[kind].append(round((low + high) / 2, 4))
            print(f"  {kind} {y:2} yards to goal: scores {100 * actual:.1f}% (n={len(rows)}), shift {out[kind][-1]:+.2f}")
    return out


# ---- fourth downs: the score changes whether a team goes for it, and whether it kicks or punts

LEADS = [-17, -9, -4, -1, 0, 3, 8, 16, 99]  # offense lead, inclusive upper bounds. Must match src/engine/context.ts
GO_PLAYS = {"Rush", "Rushing Touchdown", "Pass Reception", "Passing Touchdown", "Pass Incompletion", "Sack", "Interception",
            "Interception Return Touchdown", "Pass Interception Return", "Fumble", "Fumble Recovery (Own)", "Fumble Recovery (Opponent)"}
FIELD_ZONES = [5, 20, 30, 37, 45, 55, 70, 100]   # must match playcall.ts
DISTANCE_BUCKETS = [1, 3, 6, 10, 99]


def fourth_downs(years):
    """(go?, kick?, lead bucket, late?, distance bucket, zone, yards to goal) for each fourth-down decision in regulation."""
    rows = []
    for year in years:
        for game in load_games(year):
            for play in game["plays"]:
                if play["down"] != 4 or play["period"] > 4 or play.get("penalty") or play["offenseScore"] is None:
                    continue
                kind = play["playType"]
                action = "go" if kind in GO_PLAYS and scrimmage(play) else "punt" if kind in PUNT else "kick" if kind in FIELD_GOAL else None
                if not action:
                    continue
                clock = play["clock"]["minutes"] * 60 + play["clock"]["seconds"]
                lead = play["offenseScore"] - play["defenseScore"]
                late = play["period"] == 4
                # the late-game rules in playcall.ts decide these without the fitted effects
                if late and (lead < -3 or (lead < 0 and clock <= 240) or (lead == 0 and clock <= 240 and play["yardsToGoal"] <= 40)):
                    continue
                rows.append((action, bucket(lead, LEADS), late, bucket(play["distance"], DISTANCE_BUCKETS), bucket(play["yardsToGoal"], FIELD_ZONES),
                             play["yardsToGoal"], bucket(play["distance"], DISTANCES), year))
    return rows


def lead_columns(lead, late):
    """One column per (quarter group, lead bucket): quarters 1-3 first, then quarter 4."""
    n = len(LEADS)
    x = np.zeros((len(lead), 2 * n))
    x[np.arange(len(lead)), lead + n * late] = 1
    return x


def fit_fourth(years, league):
    rows = fourth_downs(years)
    action = np.array([r[0] for r in rows])
    lead, late = np.array([r[1] for r in rows]), np.array([r[2] for r in rows], dtype=int)
    zone, dist_bucket = np.array([r[4] for r in rows]), np.array([r[3] for r in rows])
    ytg, shown = np.array([r[5] for r in rows]), np.array([r[6] for r in rows])
    recent = np.array([r[7] for r in rows]) == years[-1]

    # going for it: log-odds of the usual share for that spot, plus a level and an effect of the score
    go = (action == "go").astype(float)
    usual = np.array([league["goOnFourth"][z][d] for z, d in zip(zone, dist_bucket)])
    x = sparse.csr_matrix(np.hstack([np.ones((len(go), 1)), lead_columns(lead, late)]))
    w = logistic_ridge(x, go, 5.0, free=1, offset=logit(usual))
    go_level, go_lead = float(w[0]), w[1:]
    print(f"  go for it: {len(go)} fourth downs, {100 * go.mean():.1f}% went, level {go_level:+.2f}")
    print("   effect of lead, quarters 1-3:", np.round(go_lead[:len(LEADS)], 2).tolist())
    print("   effect of lead, quarter 4   :", np.round(go_lead[len(LEADS):], 2).tolist())

    # kicking rather than punting, among the kicks and punts a kicker could be asked to take
    kicking = (action != "go") & (ytg + 17 <= league["kicking"]["longest"])
    a, b = league["kicking"]["attempt"]
    offset = a + b * (ytg[kicking] + 17)
    columns = np.zeros((kicking.sum(), len(DISTANCES)))
    columns[np.arange(kicking.sum()), shown[kicking]] = 1
    columns[:, REFERENCE[1]] = 0
    x = sparse.csr_matrix(np.hstack([np.ones((kicking.sum(), 1)), columns, lead_columns(lead[kicking], late[kicking])]))
    w = logistic_ridge(x, (action[kicking] == "kick").astype(float), 5.0, free=1, offset=offset)
    kick_level, kick_distance, kick_lead = float(w[0]), w[1:1 + len(DISTANCES)], w[1 + len(DISTANCES):]
    print(f"  kick or punt: {kicking.sum()} choices, {100 * (action[kicking] == 'kick').mean():.1f}% kicked, level {kick_level:+.2f}")
    print("   effect of distance to go:", np.round(kick_distance, 2).tolist())
    print("   effect of lead, quarters 1-3:", np.round(kick_lead[:len(LEADS)], 2).tolist())
    print("   effect of lead, quarter 4   :", np.round(kick_lead[len(LEADS):], 2).tolist())

    def rounded(values):
        return [round(float(v), 4) for v in values]
    return {"leads": LEADS, "go": {"level": round(go_level, 4), "lead": rounded(go_lead)},
            "kick": {"level": round(kick_level, 4), "distance": rounded(kick_distance), "lead": rounded(kick_lead)}}


def main():
    args = sys.argv[1:]
    out = "context"
    if "--out" in args:  # e.g. --out context-2002: a file for one season (the engine prefers it to context.json)
        at = args.index("--out")
        out = args[at + 1]
        args = args[:at] + args[at + 2:]
    years = [int(y) for y in args] or ([2023, 2024, 2025, 2026] if NFL else [2021, 2024, 2025, 2026])
    print(f"Pooling plays from {years}...")
    data, snaps = collect(years)
    league = json.loads((DATA / f"league-{years[-1]}.json").read_text(encoding="utf-8"))

    fits, shifts = {}, {}
    for skill in SKILLS:
        cell, zone, happened, year = data[skill]
        fits[skill] = fit_skill(cell, zone, happened, year == years[-1], league["rates"][skill])
        c, z, base, n = fits[skill]
        shifts[skill] = {"base": round(float(base), 4), "cell": [round(float(v), 4) for v in c], "zone": [round(float(v), 4) for v in z]}
        print(f"{skill:14} {n:7} plays  rate {happened.mean():.4f}  cells {np.round(c.reshape(4, -1), 2).tolist()}")
        print(f"{'':14} zones {np.round(z, 2).tolist()}")

    print("Goal line shifts:")
    goal = goal_shifts(league, fits, snaps)

    print("Fourth downs:")
    fourth = fit_fourth(years, league)

    context = {
        "source": {"years": years},
        "distances": DISTANCES,
        "zones": ZONES,
        "shift": shifts,
        # added to both gain questions of a run or a pass this many yards from the goal line (index = yards to goal - 1)
        "goal": goal,
        "fourth": fourth,
    }
    (DATA / f"{out}.json").write_text(json.dumps(context, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {out}.json")


if __name__ == "__main__":
    main()
