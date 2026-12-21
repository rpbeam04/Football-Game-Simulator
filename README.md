# Beam Brackets

Simulations and predictions for sports and other tournaments, as a set of
pages on one static site (GitHub Pages). Football is built and playable. The
other topics were separate repositories; their code now lives in
[`projects/`](projects/) and each has a page and a plan.

## The site

| Page | Topic | Status | Code | Plan |
|---|---|---|---|---|
| `football.html` | College football and the NFL | Playable | `src/`, `scripts/`, `data/` | [docs/football.md](docs/football.md), [features.md](features.md) |
| `bracketology.html` | NCAA basketball seeds and field of 68 | In development | `projects/bracketology` | [plan](docs/site-plan.md#bracketology) |
| `champions.html` | Champions of History bracket | In development | `projects/champions-of-history` | [plan](docs/site-plan.md#champions-of-history) |
| `world-cup.html` | 2026 World Cup draw and bracket | In development | `projects/world-cup-2026` | [plan](docs/site-plan.md#world-cup-2026) |
| `soccer.html` | Soccer match model | Planned | `projects/soccer` | [plan](docs/site-plan.md#soccer) |
| `racing.html` | Formula 1 race simulation | In development | `projects/racing` | [plan](docs/site-plan.md#racing) |
| `elections.html` | Canadian federal elections | In development | `projects/elections-canada` | [plan](docs/site-plan.md#elections) |
| `cfb-grades.html` | College football letter grades | Planned | `projects/cfb-grades` | [plan](docs/site-plan.md#college-football-grades) |

The home page lists every topic. The overall plan, with what is unfinished and
what must change before each topic gets a real interface, is in
[docs/site-plan.md](docs/site-plan.md).

## Repository layout

| Path | What is in it |
|---|---|
| `site/` | `topics.json` (one entry per topic; edit this to change the home page and topic pages) and `site.css` |
| `scripts/build_site.ts` | Writes the home page and topic pages into `dist/` |
| `projects/` | Code imported from the other Beam Brackets repositories, kept as it was (Python, mostly). Not part of the football build. Older versions are marked `-v1` |
| `src/`, `data/`, `scripts/`, `tests/` | The football simulator (TypeScript engine, Python fitting scripts) |
| `docs/` | Football model notes, the site plan |

Large and regenerable files from the imported repositories were left out: the
22 MB of scraped Sports-Reference pages and a pickled model (bracketology), a
copyrighted music file (Champions of History), and raw page dumps.

## Quick start

Needs Node 22.18 or newer.

```sh
npm install        # TypeScript, for type checking only
npm run typecheck && npm test
npm run serve      # build and preview the site at http://localhost:8080
npm run deploy     # build and publish to GitHub Pages (the gh-pages branch)
```

The football app is at `/football.html`. The build re-simulates the football
power ratings (several minutes) only when the engine, team data or game count
changed. For football on its own (terminal commands, data refresh, layout) see
[docs/football.md](docs/football.md).

## Adding a topic

1. Put the code in `projects/<name>/` (or in `src/` once it is TypeScript).
2. Add an entry to `site/topics.json`.
3. Add a section to [docs/site-plan.md](docs/site-plan.md).
4. `npm run build:web`; the page appears and the home page links to it.

When a topic gets a real interface, give it its own page file the way football
has, and keep the generated page only until then.
