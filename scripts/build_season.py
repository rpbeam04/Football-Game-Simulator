"""
Build the real season setup from cached CFBD files: data/seasons/<year>.json.
Makes no API calls. It holds the conference alignment, each team's roster talent
(a z-score, the ranking model's starting point), last season's final AP top 25 and each team's returning
usage (the preseason poll's other inputs; they need rankings.json of the year before and returning.json) and the regular-season schedule. Conference championship games
are left out, because the engine plays them between whichever teams earn them. Games played after the
championship week (Army-Navy) get the stage "late-<week>", so the season plays them after the championships.

Usage: python scripts/build_season.py 2026
"""
import argparse
import json
import re

from fit import talent_scores, team_list
from playdata import ROOT, raw


def slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def is_championship(game: dict, divisional: frozenset = frozenset()) -> bool:
    """
    A conference title game. Newer seasons say so in the game's notes; older ones do not, so a late conference game
    inside a conference that has divisions counts too (the only conferences that held title games then).
    """
    late = game["week"] >= 14
    return late and ((game["notes"] or "").endswith("Championship")
                     or (game["conferenceGame"] and game["homeConference"] == game["awayConference"] in divisional))


def last_final(year: int, fbs: set) -> list:
    """Last season's final AP top 25 (the poll after the bowls), as team ids; empty when that season is not downloaded."""
    path = ROOT / "data" / "raw" / "cfbd" / str(year - 1) / "rankings.json"
    if not path.exists():
        return []
    polls = [(e["seasonType"] == "postseason", e["week"], p) for e in raw(year - 1, "rankings.json")
             for p in e["polls"] if p["poll"] == "AP Top 25"]
    final = max(polls, key=lambda x: x[:2])[2]
    return [slug(r["school"]) for r in sorted(final["ranks"], key=lambda r: r["rank"]) if r["school"] in fbs]


def returning_usage(year: int, fbs: set) -> dict:
    """Share of last season's usage that returns, minus the FBS average, by team id; empty when not downloaded."""
    path = ROOT / "data" / "raw" / "cfbd" / str(year) / "returning.json"
    if not path.exists():
        return {}
    share = {t["team"]: t["usage"] for t in raw(year, "returning.json") if t["usage"] is not None and t["team"] in fbs}
    mean = sum(share.values()) / len(share)
    return {slug(team): round(value - mean, 3) for team, value in sorted(share.items())}


def build(year: int) -> dict:
    teams = raw(year, "teams.json")
    fbs = {t["school"] for t in teams}
    games = raw(year, "games_regular.json")
    divisional = frozenset(t["conference"] for t in teams if t["division"]) if not any(
        (g["notes"] or "").endswith("Championship") for g in games) else frozenset()
    with_title_game = {g["homeConference"] for g in games if is_championship(g, divisional)}
    title_week = max(g["week"] for g in games if is_championship(g, divisional))

    conferences, independents = [], []
    for name in sorted({t["conference"] for t in teams}):
        members = sorted((t for t in teams if t["conference"] == name), key=lambda t: t["school"])
        if name == "FBS Independents":
            independents = [slug(t["school"]) for t in members]
            continue
        divisions = {}
        for t in members:
            if t["division"]:
                divisions.setdefault(t["division"], []).append(slug(t["school"]))
        championship = None
        if name in with_title_game:
            championship = "divisionWinners" if divisions else "topTwo"
        conferences.append({"id": slug(name), "name": name, "teams": [slug(t["school"]) for t in members],
                            "divisions": divisions or None, "championship": championship})

    def team_id(name: str) -> str:
        return slug(name) if name in fbs else "fcs-" + slug(name)

    fcs = {}
    schedule = []
    for g in sorted(games, key=lambda g: (g["week"], g["startDate"], g["id"])):
        if is_championship(g, divisional):
            continue
        for side in ("home", "away"):
            if g[f"{side}Team"] not in fbs:
                fcs[team_id(g[f"{side}Team"])] = g[f"{side}Team"]
        stage = f"late-{g['week']}" if g["week"] > title_week else f"week-{g['week']}"
        schedule.append({"id": str(g["id"]), "stage": stage,
                         "home": team_id(g["homeTeam"]), "away": team_id(g["awayTeam"]),
                         "neutral": bool(g["neutralSite"]), "conference": bool(g["conferenceGame"])})
    names = team_list(year)
    talent = {slug(n): round(float(z), 3) for n, z in zip(names, talent_scores(year, names)) if n in fbs}
    return {"season": year, "conferences": conferences, "independents": independents, "talent": talent,
            "lastFinal": last_final(year, fbs),
            "returning": returning_usage(year, fbs), "strength": strength_priors(year, fbs),
            "fcs": [{"id": i, "name": n} for i, n in sorted(fcs.items())], "schedule": schedule}


def strength_priors(year: int, fbs: set) -> dict:
    """[mean, sd] of each team's strength in points before the season (scripts/fit_strength.py), by team id."""
    path = ROOT / "data" / "kalman.json"
    priors = json.loads(path.read_text(encoding="utf-8"))["priors"].get(str(year), {}) if path.exists() else {}
    return {team: value for team, value in priors.items() if team in {slug(n) for n in fbs}}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("year", type=int)
    year = parser.parse_args().year
    data = build(year)
    path = ROOT / "data" / "seasons" / f"{year}.json"
    path.parent.mkdir(exist_ok=True)
    lines = ",\n".join("    " + json.dumps(g) for g in data["schedule"])
    head = {k: v for k, v in data.items() if k != "schedule"}
    text = json.dumps(head, ensure_ascii=False)[:-1] + ',\n  "schedule": [\n' + lines + "\n  ]\n}\n"
    path.write_text(text, encoding="utf-8")
    print(f"Wrote {len(data['conferences'])} conferences, {len(data['schedule'])} games, "
          f"{len(data['fcs'])} FCS opponents -> {path.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
