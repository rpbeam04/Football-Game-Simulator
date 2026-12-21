# Football Game Simulator

Roadmap and code standards: `features.md`. Model notes: `docs/model.md`.

## The site

- This repository is the Beam Brackets site: `README.md`, `site/topics.json` (topic pages), `docs/site-plan.md` (plan for each topic).
- `projects/` holds imported Python code from the other Beam Brackets repositories, kept as it was. The rules below apply to football and to new TypeScript modules; `projects/` is legacy until a topic is ported.
- The football app is `dist/football.html`; `dist/index.html` is the generated home page (`scripts/build_site.ts`). Football docs: `docs/football.md`.

## Rules

- Keep code simple and readable; features should be modules that can be swapped in.
- `src/engine/` is pure: no file, network, console or DOM access. Logic and UI never depend on each other.
- All randomness goes through `src/engine/rng.ts` so seeds replay exactly.
- Only `scripts/cfbd_fetch.py` calls the CFBD API. The API is capped: cache everything, request broadly.
- The API key comes from the `cfbd_key` environment variable. Never print or commit it.
- TypeScript runs directly in Node: erasable syntax only, `.ts` import extensions.
- Betting lines and third-party ratings grade the model; they are never inputs.
- Prefer numbers fitted from data over hand-set constants.
- The play questions in `scripts/playdata.py` and `src/engine/outcomes.ts` must match.

## Checks

`npm run typecheck && npm test`. After any model change also run `npm run validate`
(stays near real FBS averages) and `npm run matrix` (mismatches still make sense), and `scripts/evaluate.py` (predictions did not get worse).

## Working notes

State (Dec 2026): the engine, ratings, penalties, season model (schedule, standings, AP-style poll, 12-team playoff)
and the web app (game sim, power ratings, Season page with one or many seasons) are built and deployed to the
`gh-pages` branch. The open work is the High Priority Backlog in `features.md`; known problems there include a Big 12 bias in season results (the poll side is fixed; the game ratings still compress conferences, see `features.md`).

- Ask before committing, pushing or deploying (`npm run deploy` publishes `gh-pages`). Do these only when told to.
- `data/raw/` and `data/eval/` are not in git. Anything that refits models or rebuilds a season file needs the CFBD
  download (`scripts/cfbd_fetch.py`, key in the `cfbd_key` environment variable) and Python with scipy. The simulator,
  the web app and the tests run from the committed files in `data/` alone.
- Web pages rebuild with `npm run build:web`. The build re-simulates the power ratings (several minutes) only when the
  engine, team data or game count changed.
- Text in the web app must be large enough to read comfortably (the user finds it small): size in rem so the device
  text setting applies, including small labels, play-by-play details, table cells and charts.
- Fit effects from data instead of hand-set rules. High priority: field position and down-and-distance effects on
  plays (simulated teams punt too often and kick too few field goals); score-aware fourth downs (`fourthDown` in
  `src/engine/playcall.ts` ignores the score before quarter 4; in 2025-26 data, on 4th and 7-10 from the opponent's
  21-30, teams went 2% of the time leading by 9+ and 13% trailing by 9+).
- Files use CRLF line endings. Keep them when editing by script.
- The Season page's Stats tab has no player statistics because the model has no players.
- The NFL is built in beside college football (`LEAGUE=nfl` for Python scripts, `data/nfl/`, `scripts/nfl_fetch.py`, a league switch on the web main menu; see `docs/model.md`, "The NFL"). Its fetch script is the only other script that uses the network (nflverse, no key). Nothing of it is committed yet.
