"""
How often is a team's first-choice quarterback not playing? Fits a two-state chain over the games of every cached NFL season
with play-by-play: data/nfl/availability.json = {startOut: chance he misses a game after playing the one before,
stayOut: chance he misses the next one too, ...}. Injuries come in runs, which a flat rate per game would not give.

A game counts as missed when the season's most used passer threw under 30% of his team's dropbacks in it (hurt early, sitting,
or a backup who got the start). The first-choice passer is chosen with hindsight (most dropbacks of the season), so a
quarterback who lost the job in week 3 shows up as a long run of misses; that is a rate of change as much as of injury.

Receivers get a chain of the same kind, pooled over each team's five most targeted: a game counts as missed when he was not targeted
at all although his share of the season's targets says he would be about three times (a game script that never needs him is rare
at that volume, so this is mostly injury and suspension). `receivers` in the same file.

Usage: LEAGUE=nfl python scripts/fit_availability.py
"""
import json
from collections import Counter, defaultdict

from playdata import DATA, RAW, load_games

MISSED_BELOW = 0.30


def team_seasons():
    """(season, team) -> list of (week, share of the team's dropbacks taken by the season's most used passer)."""
    for year in range(1999, 2030):
        if not (RAW / str(year) / "passers.json").exists():
            continue
        by_game = defaultdict(Counter)  # (team, week, game) -> passer -> dropbacks
        season = defaultdict(Counter)
        for game in load_games(year):
            if game["week"] >= 100:
                continue
            for play in game["plays"]:
                if play.get("passer") and play["playType"] != "Penalty":
                    by_game[(play["offense"], game["week"], game["id"])][play["passer"]] += 1
                    season[play["offense"]][play["passer"]] += 1
        for team, counts in season.items():
            first = counts.most_common(1)[0][0]
            games = sorted((week, c[first] / sum(c.values())) for (t, week, _), c in by_game.items() if t == team)
            yield year, team, games


def receiver_runs():
    """For each of a team's five most targeted receivers of a season: the weeks he was expected to be targeted and whether he was, in order."""
    for year in range(1999, 2030):
        if not (RAW / str(year) / "carriers.json").exists():
            continue
        season = defaultdict(Counter)
        by_game = defaultdict(Counter)  # (team, week, game) -> receiver -> targets
        for game in load_games(year):
            if game["week"] >= 100:
                continue
            for play in game["plays"]:
                if play.get("target"):
                    season[play["offense"]][play["target"]] += 1
                    by_game[(play["offense"], game["week"], game["id"])][play["target"]] += 1
        for team, counts in season.items():
            total = sum(counts.values())
            for who, n in counts.most_common(5):
                if n < 20:
                    continue
                weeks = sorted((week, c) for (t, week, _), c in by_game.items() if t == team)
                yield year, who, [(week, c[who] == 0) for week, c in weeks if n / total * sum(c.values()) >= 3]


def chain(runs) -> dict:
    stay_in = to_out = stay_out = back = missed = games = 0
    for states in runs:
        games += len(states)
        missed += sum(states)
        for before, after in zip(states, states[1:]):
            if before:
                stay_out += after
                back += not after
            else:
                to_out += after
                stay_in += not after
    return {"games": games, "share": round(missed / games, 4),
            "startOut": round(to_out / (to_out + stay_in), 4), "stayOut": round(stay_out / (stay_out + back), 4)}


def main() -> None:
    stay_in = to_out = stay_out = back = missed = games = seasons = 0
    for _, _, played in team_seasons():
        seasons += 1
        states = [share < MISSED_BELOW for _, share in played]
        games += len(states)
        missed += sum(states)
        for before, after in zip(states, states[1:]):
            if before:
                stay_out += after
                back += not after
            else:
                to_out += after
                stay_in += not after
    out = {
        "teamSeasons": seasons, "games": games, "share": round(missed / games, 4),
        "startOut": round(to_out / (to_out + stay_in), 4), "stayOut": round(stay_out / (stay_out + back), 4),
        "receivers": chain([[out for _, out in weeks] for _, _, weeks in receiver_runs()]),
    }
    (DATA / "availability.json").write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    print(out)


if __name__ == "__main__":
    main()
