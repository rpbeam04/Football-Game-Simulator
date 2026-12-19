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
import datetime
import json
import re
from collections import Counter, defaultdict

from fit import talent_scores, team_list
from playdata import ROOT, raw


def slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def title_games(games: list, division: dict) -> set:
    """
    Ids of the conference title games. Newer seasons say so in the game's notes. Older ones do not, so a late
    conference game counts when both teams played more conference games than is usual in their conference: the regular
    schedule gives every team the same number, and only the title game adds one for exactly two teams. A conference with
    divisions that the count misses (unbalanced schedules) has its one late cross-division game instead.
    """
    if any((g["notes"] or "").endswith("Championship") for g in games):
        return {g["id"] for g in games if g["week"] >= 14 and (g["notes"] or "").endswith("Championship")}
    played = defaultdict(int)
    for g in games:
        if g["conferenceGame"] and g["homeConference"] == g["awayConference"]:
            played[g["homeTeam"]] += 1
            played[g["awayTeam"]] += 1
    usual = {}
    teams_of = defaultdict(list)
    for team, n in played.items():
        teams_of[team_conference(games, team)].append(n)
    for conference, counts in teams_of.items():
        usual[conference] = Counter(counts).most_common(1)[0][0]
    late = [g for g in games if g["week"] >= 14 and g["conferenceGame"] and g["homeConference"] == g["awayConference"]]
    found = [g for g in late if played[g["homeTeam"]] > usual.get(g["homeConference"], 99)
             and played[g["awayTeam"]] > usual.get(g["homeConference"], 99)]
    for conference in {g["homeConference"] for g in late} - {g["homeConference"] for g in found}:
        across = [g for g in late if g["homeConference"] == conference and division.get(g["homeTeam"])
                  and division.get(g["homeTeam"]) != division.get(g["awayTeam"])]
        if len(across) == 1:
            found += across
    return {g["id"] for g in found}


def team_conference(games: list, team: str) -> str:
    for g in games:
        if g["homeTeam"] == team:
            return g["homeConference"]
        if g["awayTeam"] == team:
            return g["awayConference"]
    return ""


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


def week_of(games: list) -> dict:
    """The week of each game id. CFBD calls the opening games of "week 0" (a week before most teams start) week 1, so
    week 1 games more than 10 days before the first week 2 game are moved to week 0."""
    second = min((g["startDate"][:10] for g in games if g["week"] == 2), default=None)
    if second is None:
        return {g["id"]: g["week"] for g in games}
    cutoff = (datetime.date.fromisoformat(second) - datetime.timedelta(days=10)).isoformat()
    return {g["id"]: 0 if g["week"] == 1 and g["startDate"][:10] < cutoff else g["week"] for g in games}


def build(year: int) -> dict:
    teams = raw(year, "teams.json")
    fbs = {t["school"] for t in teams}
    games = raw(year, "games_regular.json")
    titles = title_games(games, {t["school"]: t["division"] for t in teams if t["division"]})
    with_title_game = {g["homeConference"] for g in games if g["id"] in titles}
    title_week = max(g["week"] for g in games if g["id"] in titles)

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
    weeks = week_of(games)
    for g in sorted(games, key=lambda g: (weeks[g["id"]], g["startDate"], g["id"])):
        if g["id"] in titles:
            continue
        for side in ("home", "away"):
            if g[f"{side}Team"] not in fbs:
                fcs[team_id(g[f"{side}Team"])] = g[f"{side}Team"]
        stage = f"late-{g['week']}" if g["week"] > title_week else f"week-{weeks[g['id']]}"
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
