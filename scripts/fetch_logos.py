"""
Download team logos to data/logos/<id>.png (for light backgrounds) and <id>-dark.png (for dark backgrounds).
Reads teams_all.json of the CFBD download (python scripts/cfbd_fetch.py 2026 --only allteams) and takes every FBS and
FCS team's logo from the CFBD image server (not the API). Logos are 96 px, keyed by the school's id without "fcs-":
the web app strips that prefix, so a team keeps its logo in any season.

Usage: python scripts/fetch_logos.py [--force]
"""
import argparse
import json
import os
import re
import ssl
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SIZE = 96


def slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def download(job: tuple) -> str:
    url, path = job
    context = ssl.create_default_context(cafile=os.environ.get("SSL_CERT_FILE") or os.environ.get("REQUESTS_CA_BUNDLE"))
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "logo-fetch"}), timeout=30, context=context) as r:
            path.write_bytes(r.read())
        return ""
    except Exception as e:
        return f"{path.name}: {e}"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()
    teams = json.loads((ROOT / "data" / "raw" / "cfbd" / "2026" / "teams_all.json").read_text(encoding="utf-8"))
    out = ROOT / "data" / "logos"
    out.mkdir(exist_ok=True)
    jobs = []
    for t in teams:
        if t["classification"] not in ("fbs", "fcs") or not t.get("logos"):
            continue
        for kind, suffix in (("logos", ""), ("logos-dark", "-dark")):
            url = next((u for u in t["logos"] if f"/{kind}/{SIZE}/" in u), None)
            path = out / f"{slug(t['school'])}{suffix}.png"
            if url and (args.force or not path.exists()):
                jobs.append((url, path))
    with ThreadPoolExecutor(8) as pool:
        errors = [e for e in pool.map(download, jobs) if e]
    print(f"Downloaded {len(jobs) - len(errors)} of {len(jobs)} logos -> data/logos")
    for e in errors[:10]:
        print("failed", e)


if __name__ == "__main__":
    main()
