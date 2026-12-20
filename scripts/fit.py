"""
Fits opponent-adjusted team ratings from play-by-play.

For every skill (sack, completion, explosive run, ...) each play is modeled as

    log-odds = league average + home field + offense effect - defense effect

and a team's effect = (talent weight x roster talent) + what its own plays show.
The second part is pulled toward zero (ridge penalty), so a team needs evidence
to move away from what its talent suggests. The talent weight is fitted from the
data. Each skill gets its own penalty: the one whose ratings, fitted on earlier
weeks, best predict the plays of the weeks that follow. SHRINKAGE then scales
them all down, because predicting whole games (evaluate.py) shows that the
play-by-play choice pulls teams too close together.
"""
import numpy as np
from scipy import sparse
from scipy.sparse.linalg import spsolve

from playdata import RAW, raw, scrimmage, skill_events

SKILLS = ["sack", "interception", "completion", "passExplosive", "passGain", "rushExplosive", "rushGain", "fumble"]
# For these, the event happening is bad for the offense.
BAD_FOR_OFFENSE = {"sack", "interception", "fumble"}
PENALTIES = [5, 10, 20, 40, 80, 160, 320, 640, 1280]
# Fit on everything before a week, predict from there to the next entry.
SPLIT_WEEKS = [4, 7, 10, 13]
SHRINKAGE = 0.3  # chosen on 2026 weeks 7-10, then checked on the weeks after
FCS = "FCS"  # every non-FBS opponent is rated as one team
# Finishing drives: on third and fourth downs and inside the 20 some teams do better or worse than their all-down ratings
# say (an offense that converts, a defense that holds). These skills get a second effect that counts only on those snaps.
LEVERAGE_SKILLS = ["sack", "interception", "completion", "passExplosive", "passGain", "rushExplosive", "rushGain"]
# how much harder the leverage effects are pulled toward zero than the all-down ones (they rest on a third of the plays)
LEVERAGE_PENALTY = 4.0


def is_leverage(down: int, yards_to_goal: int) -> bool:
    """The engine asks the same question in src/engine/matchup.ts."""
    return down >= 3 or yards_to_goal <= 20


def team_list(year: int) -> list:
    return sorted(t["school"] for t in raw(year, "teams.json")) + [FCS]


def talent_scores(year: int, teams: list) -> np.ndarray:
    """Roster talent as a z-score across FBS. Unknown teams count as average, and so does everyone before CFBD's talent ratings (2015)."""
    if not (RAW / str(year) / "talent.json").exists():
        return np.zeros(len(teams))
    talent = {t["team"]: t["talent"] for t in raw(year, "talent.json")}
    known = np.array([talent[t] for t in teams if t in talent])
    return np.array([(talent[t] - known.mean()) / known.std() if t in talent else 0.0 for t in teams])


def observations(games: list, teams: list) -> dict:
    """skill -> arrays of (offense, defense, home, happened, week, leverage)."""
    index = {t: i for i, t in enumerate(teams)}
    fcs = index[FCS]
    rows = {skill: [] for skill in SKILLS}
    for game in games:
        for play in game["plays"]:
            snap = scrimmage(play)
            if not snap:
                continue
            offense, defense = index.get(play["offense"], fcs), index.get(play["defense"], fcs)
            home = 0 if game["neutral"] else 1 if play["offense"] == play["home"] else -1
            for skill, happened in skill_events(play, snap):
                rows[skill].append((offense, defense, home, happened, game["week"], int(is_leverage(play["down"], play["yardsToGoal"]))))
    return {skill: np.array(values, dtype=np.int64).T for skill, values in rows.items()}


def design(offense, defense, home, talent, teams: int, leverage=None):
    """
    Columns: average, home, offense talent, defense talent, offense teams, defense teams, and (for the leverage skills)
    offense teams and defense teams again, counting only on leverage snaps.
    """
    n = len(offense)
    columns = [np.zeros(n, int), np.ones(n, int), np.full(n, 2), np.full(n, 3), 4 + offense, 4 + teams + defense]
    values = [np.ones(n), home, talent[offense], talent[defense], np.ones(n), np.ones(n)]
    width = 4 + 2 * teams
    if leverage is not None:
        columns += [4 + 2 * teams + offense, 4 + 3 * teams + defense]
        values += [leverage.astype(float), leverage.astype(float)]
        width += 2 * teams
    rows = np.repeat(np.arange(n), len(columns))
    return sparse.csr_matrix((np.stack(values, 1).ravel(), (rows, np.stack(columns, 1).ravel())), shape=(n, width))


def logistic_ridge(x, y, penalty: float, free: int = 4, offset=0.0, extra: int = 0) -> np.ndarray:
    """Newton's method. The first `free` columns are not penalized, and the last `extra` ones are penalized more."""
    strength = np.full(x.shape[1], float(penalty))
    if extra:
        strength[-extra:] *= LEVERAGE_PENALTY
    strength[:free] = 1e-6
    weights = np.zeros(x.shape[1])
    for _ in range(30):
        p = 1 / (1 + np.exp(-(x @ weights + offset)))
        gradient = x.T @ (y - p) - strength * weights
        hessian = (x.T @ x.multiply((p * (1 - p))[:, None]) + sparse.diags(strength)).tocsc()
        step = spsolve(hessian, gradient)
        weights += step
        if np.abs(step).max() < 1e-6:
            break
    return weights


def choose_penalty(x, y, week, offset=None, free: int = 4, extra: int = 0) -> int:
    """The penalty whose ratings best predict weeks they were not fitted on."""
    offset = np.zeros(len(y)) if offset is None else offset
    losses = np.zeros(len(PENALTIES))
    for start, end in zip(SPLIT_WEEKS, SPLIT_WEEKS[1:] + [10_000]):
        train, test = week < start, (week >= start) & (week < end)
        if not train.any() or not test.any():
            continue
        for i, penalty in enumerate(PENALTIES):
            weights = logistic_ridge(x[train], y[train], penalty, free, offset[train], extra)
            p = 1 / (1 + np.exp(-(x[test] @ weights + offset[test])))
            losses[i] -= np.sum(y[test] * np.log(p) + (1 - y[test]) * np.log(1 - p))
    if not losses.any():
        raise SystemExit("Choosing penalties needs plays from before and after week " + str(SPLIT_WEEKS[0]))
    return PENALTIES[int(np.argmin(losses))]


def fit_skill(data, talent: np.ndarray, penalty: int | None = None, leverage: bool = False) -> dict:
    offense, defense, home, happened, week, snap = data
    teams = len(talent)
    extra = 2 * teams if leverage else 0
    x, y = design(offense, defense, home, talent, teams, snap if leverage else None), happened.astype(float)
    if penalty is None:
        penalty = choose_penalty(x, y, week, extra=extra) * SHRINKAGE
    w = logistic_ridge(x, y, penalty, extra=extra)
    fitted = {
        "average": w[0],
        "home": w[1],
        "talent": (w[2], w[3]),
        "penalty": penalty,
        # total effect on the chance of the event, in log-odds
        "offense": w[2] * talent + w[4:4 + teams],
        "defense": w[3] * talent + w[4 + teams:4 + 2 * teams],
    }
    if leverage:
        # what the team does differently on third and fourth downs and inside the 20, on top of the all-down effect
        fitted["leverageOffense"] = w[4 + 2 * teams:4 + 3 * teams]
        fitted["leverageDefense"] = w[4 + 3 * teams:]
    return fitted


def fit_all(games: list, year: int, penalties: dict | None = None, talent_weight: float = 1.0, leverage: bool = True) -> tuple[list, dict]:
    """talent_weight=0 switches the talent starting point off, for testing."""
    teams = team_list(year)
    talent = talent_scores(year, teams) * talent_weight
    data = observations(games, teams)
    return teams, {s: fit_skill(data[s], talent, penalties and penalties[s], leverage and s in LEVERAGE_SKILLS) for s in SKILLS}


def shrink(samples: dict) -> dict:
    """
    Team averages pulled toward the overall average, more for teams with few or
    noisy samples (empirical Bayes). Returns each team's distance from average.
    """
    samples = {t: np.array(v, float) for t, v in samples.items() if len(v) >= 2}
    overall = np.concatenate(list(samples.values())).mean()
    within = np.mean([v.var(ddof=1) for v in samples.values()])
    means = np.array([v.mean() for v in samples.values()])
    noise = np.mean([within / len(v) for v in samples.values()])
    between = max(means.var() - noise, 1e-9)
    return {t: float((v.mean() - overall) * between / (between + within / len(v))) for t, v in samples.items()}
