"""
Build the real setup of an NFL season from the cached nflverse files: data/nfl/seasons/<year>.json.
The regular-season schedule (every week, byes included), the conferences and divisions, and the team strength
priors of scripts/fit_strength_nfl.py. Makes no network calls.

Usage: LEAGUE=nfl python scripts/build_season_nfl.py 2024
"""
import argparse
import json

from playdata import DATA, NFL, raw

if not NFL:
    raise SystemExit("Run with LEAGUE=nfl")


def build(year: int) -> dict:
    teams = raw(year, "teams.json")
    slug = {t["school"]: t["slug"] for t in teams}
    conferences = []
    for name in ("AFC", "NFC"):
        divisions = {}
        for t in sorted((t for t in teams if t["conference"] == name), key=lambda t: t["slug"]):
            divisions.setdefault(f"{name} {t['division']}", []).append(t["slug"])
        conferences.append({"id": name.lower(), "name": name, "teams": sorted(s for d in divisions.values() for s in d),
                            "divisions": divisions, "championship": None})
    games = sorted(raw(year, "games_regular.json"), key=lambda g: (g["week"], g["startDate"], g["id"]))
    schedule = [{"id": g["id"], "stage": f"week-{g['week']}", "home": slug[g["homeTeam"]], "away": slug[g["awayTeam"]],
                 "neutral": bool(g["neutralSite"]), "conference": bool(g["conferenceGame"])} for g in games]
    kalman = json.loads((DATA / "kalman.json").read_text(encoding="utf-8"))
    return {"season": year, "conferences": conferences, "independents": [], "talent": {}, "fcs": [],
            "strength": kalman["priors"].get(str(year), {}), "schedule": schedule}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("years", type=int, nargs="+")
    for year in parser.parse_args().years:
        data = build(year)
        path = DATA / "seasons" / f"{year}.json"
        path.parent.mkdir(exist_ok=True)
        lines = ",\n".join("    " + json.dumps(g) for g in data["schedule"])
        head = json.dumps({k: v for k, v in data.items() if k != "schedule"}, ensure_ascii=False)[:-1]
        path.write_text(head + ',\n  "schedule": [\n' + lines + "\n  ]\n}\n", encoding="utf-8")
        print(f"{year}: {len(data['schedule'])} games, weeks {data['schedule'][0]['stage']}..{data['schedule'][-1]['stage']} -> {path.relative_to(path.parents[2])}")


if __name__ == "__main__":
    main()
