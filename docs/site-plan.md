# Beam Brackets site plan

Where each topic stands, what is unfinished, and what has to change in the code
before a user interface can go on the site. The football app is built; the rest
were separate repositories and now sit in `projects/`.

## Cross-cutting decisions

These apply to every topic, so settle them once.

1. **The site is static.** GitHub Pages cannot run Streamlit, Flask or Kivy. Each topic needs one of:
   - *Client side:* the model is ported to TypeScript and runs in the browser (what football does). Best for anything interactive: Champions of History, the World Cup draw, elections, racing.
   - *Precomputed:* Python runs offline (or on a schedule in GitHub Actions) and writes JSON that the page reads. Best for anything that needs scraping or heavy fitting: bracketology seeds, soccer ratings, CFB grades.
   Rule of thumb: fit in Python, simulate in TypeScript, and ship fitted numbers as JSON in `data/<topic>/`.
2. **Shared simulation code.** Football's pure engine rules apply to every new TypeScript module: no file, network or DOM access in the engine, randomness only through `src/engine/rng.ts` so seeds replay. New engines go in `src/<topic>/` and use the same `rng.ts`. A small shared tournament module (single elimination bracket, seeding, group tables, Monte Carlo odds) would serve Champions of History, bracketology, the World Cup and the playoff; build it once.
3. **Data and licensing.** Check before publishing any scraped data: Sports-Reference (terms forbid bulk scraping and republishing), Warren Nolan, FBref/Opta (soccer), sportslogos.net (logos are trademarked), Wikipedia (CC BY-SA: credit and link text and images), Elections Canada (open license), FIFA (rankings and flags). Publish fitted numbers and derived ratings, not raw copies. Third-party ratings may grade a model but are never inputs (the project rule).
4. **Secrets.** No keys in the repository. The CFB notebook and any fetch script read keys from environment variables; Actions use repository secrets.
5. **Repository hygiene.** `projects/` holds code as imported (no history). Each project gets a `requirements.txt` and a README line saying how to run it. Regenerable files (scraped pages, pickles, dumps) stay out; the build scripts that make them are kept. Hard-coded years and paths are the common debt.
6. **Pages and design.** Topic pages are generated from `site/topics.json` until a real UI exists. Text is sized in rem (the user finds small text hard to read). Phone-first, one stylesheet, hash routes inside a topic page.
7. **Tests.** Each topic gets a few tests before its UI: seed replay, a tiny known bracket, and a check that fitted data files load.

Suggested order, easiest and most valuable first:
**Champions of History** (small, self-contained, no data rights problem, a good test of the shared bracket module) →
**World Cup 2026 draw** (the draw and schedule are done; needs only a match model) →
**Soccer match model** (feeds the World Cup page) →
**Bracketology** (largest data job, but the model exists and March is the audience) →
**Elections** →
**Racing** →
**CFB grades** (folded into the football Season page, not a page of its own).

---

## Bracketology

**Code:** `projects/bracketology` (2024 rewrite), `projects/bracketology-v1` (2022 to 2023 scripts; reference only).

**What exists**
- `classes.py`: `Team`, `Game`, `Conference`, `Player` (players unfinished).
- `fetch.py`: scrapers for Sports-Reference box scores and team stats, Warren Nolan RPI and NET, Wikipedia tournament seeds.
- `data.py` builds per-season training tables; `model.py` fits an extra-trees regressor that predicts a team's seed; `Model/` has data for 2019 and 2021 to 2024.
- `bracket.py` builds the 68-team field: automatic bids, at-large teams, bubble, First Four, seed lines.
- `logos.py`, `plots.py`, `tests.py`.

**Unfinished**
- Women's tournament only partly wired.
- Player classes and stats not used by the model.
- No tournament simulation or bracket layout (the HTML bracket in `bracket.py` is commented out).
- No odds output: only a single predicted seed per team.
- Model quality never reported (no held-out score kept with the code).

**Changes needed before a UI**
1. Take the year, gender and conference champions out of `main.py`; read them from a data file or the Wikipedia scrape.
2. Add a `requirements.txt`; retrain the model (the pickle was left out) and save it as portable output: write predicted seeds and metrics to JSON rather than a pickle.
3. Keep a held-out evaluation (leave one season out) and report it, as football does with `evaluate.py`.
4. Replace the seed regressor with something that gives a distribution (or add a bootstrap) so the page can show each team's bid odds and seed range.
5. Turn `bracket.py` into a function that returns the field as data (teams, seeds, regions), with the printing and file writing split out.
6. Add a tournament simulation (needs a game model: rating difference to win probability, fitted on past tournament games) using the shared bracket module.
7. A daily or weekly Actions job that fetches, retrains and writes `data/bracketology/field.json`. Check the scraping terms first.
8. Logos: use team names and colors only, or check rights before including logos.

**UI when ready:** the projected field by seed line, a bubble list (last four in, first four out), team pages with odds, and a bracket simulator.

## Champions of History

**Code:** `projects/champions-of-history` (current Flask app), `projects/champions-of-history-v1` (first Replit scripts: rating from article word count, logistic win probability).

**What exists**
- Wikipedia scraper and the vital-articles "People" list (about 2,000 people) plus invitees.
- Seeding of 32 per seed line into regions (`services.py`, `regions.csv`); seed order and bracket HTML (`utils.py`).
- `main.py`: simulation with seed-weight exponents per round and a hand-written per-round blacklist of figures who cannot advance past certain rounds.
- Flask routes for the bracket and a preview.

**Unfinished**
- The goal in its README is a full bracket where the user simulates the games; today the simulation runs in a script.
- The win model is hand-set: exponents by round and a blacklist.
- No fixed rule for who is invited, and no list of the final field in the repository's data.

**Changes needed before a UI**
1. Drop Flask. Make `main.py`'s simulation a TypeScript module (`src/tournament/`) using `rng.ts`, and export the field and seeds as JSON from the Python scripts.
2. Replace the blacklist with a rule that is written down and testable (for example a cap by era or a "fame" rating). Fit what can be fitted: page views and article length are public numbers, and a simple logistic model of both would replace the hand-set constants.
3. Cache what the scrape pulls (summary, image URL, birth and death years) in one `people.json`; add credit lines for Wikipedia text and images.
4. Tests for seed order, region sizes and replay by seed.
5. The music file was removed from the import (copyright); the UI should have no sound unless the user supplies their own.
6. The v1 repository can be deleted from `projects/` once nothing else needs it.

**UI when ready:** the full bracket with a "sim next game", "sim round" and "sim all" button, people cards with a line of text and a picture, and a share link by seed.

## World Cup 2026

**Code:** `projects/world-cup-2026`.

**What exists**
- A Streamlit draw simulator: pots from the FIFA ranking with the hosts (Mexico, Canada, United States) in pot 1, confederation limits (two UEFA, otherwise one), placeholders for playoff winners, flags.
- Scripts for the 104-match schedule (`schedule.csv`), the 495-row third-place assignment table (`3rdplace.csv`), knockout matches, rankings and flags.

**Unfinished**
- No match model, group stage, third-place ranking or knockout simulation.
- The real tournament (11 June to 19 July 2026) has been played, so the page is a replay and comparison tool as well as a draw simulator.

**Changes needed before a UI**
1. Port the draw to TypeScript (`src/worldcup/draw.ts`): pot rules, confederation limits, host placement, retry on dead ends. Test that every draw is legal.
2. Build the match model in the soccer module (below): team ratings to goals, then penalties for ties in knockout games.
3. Group tables with the real tiebreakers; ranking of the eight best third-place teams; use `3rdplace.csv` for the bracket slots.
4. Load the real results as a data file. Compare the pre-tournament model's odds to what happened, as football does for predictions.
5. Move the flags into `data/worldcup/flags/` (check the license) or draw them with emoji or text.

**UI when ready:** a draw page, a group table page, and the bracket with odds for each team to reach each round, with a toggle to show what really happened.

## Soccer

**Code:** `projects/soccer` (176 lines in all).

**What exists**
- A formation parser from a text description (keywords such as narrow, wide, wingbacks, false 9).
- A Poisson goals demo (a fixed rate of 0.8).
- An FBref scraper for Big 5 league player stats (shooting, passing, creation, possession, defense).

**Unfinished:** the match engine, ratings, any fitted numbers, tests. It is a start rather than a model.

**Changes needed before a UI**
1. Pick a data source whose license allows the use: free options are football-data.co.uk (results, odds for grading) and openly licensed match event data; FBref data is not for republishing. Betting odds only grade the model (project rule).
2. Fit a team model: goals scored and conceded with home advantage (a Dixon-Coles style Poisson fit by maximum likelihood), with ratings that update by match. Do the fitting in Python, ship the numbers as JSON, simulate in TypeScript.
3. Evaluate on held-out matches (log-loss and calibration of win/draw/loss) the way `evaluate.py` does for football.
4. Add national teams (needed by the World Cup page): ratings from international matches, with weights for match type and age.
5. The formation parser and player stats can wait until a player model is useful; keep them under `projects/soccer/` and do not block on them.

**UI when ready:** a match predictor (two teams, scoreline odds) and a league table simulator for one or two leagues.

## Racing

**Code:** `projects/racing`.

**What exists**
- `sim.py`: qualifying and a lap-by-lap race (normal lap times, retirement rate, DRS bonus, start roll-off, a following penalty, an overtaking threshold from track attributes).
- `setup.py`: driver, track and rule presets from CSV and JSON; `main.py`: 1,000-race Monte Carlo with plots.
- `fetch.py`: FastF1 loader; 2023 and 2024 data files.
- `WIP/`: a PuLP tire strategy optimizer and a separate NASCAR simulation.

**Unfinished:** the presets are placeholders (one test circuit, made-up drivers); `fetch.py` has stubs that return empty results; the Kivy GUI is a 12-line stub; tire wear, pit stops, safety cars and weather are absent from the main simulation; nothing is fitted.

**Changes needed before a UI**
1. Fit from FastF1 laps: driver and team pace (a mixed model of lap time on driver, team, track, tire compound, fuel load), tire degradation by compound, retirement rate by cause, safety car frequency by track.
2. Add real circuits and rules as data files (lap count, pit loss, overtaking difficulty fitted from past position changes).
3. Add pit stops and tire strategy to `sim.py` (the WIP optimizer shows the idea; move its hard-coded tire numbers into the fitted data).
4. Decide where it runs: port `sim.py` to TypeScript (about 300 lines, simple) so the browser can run it; keep FastF1 fetching and fitting in Python.
5. Remove the Kivy stub. Fix the FastF1 cache path, and add a `requirements.txt`.
6. Tests: seed replay, finishing orders are permutations, a faster driver wins more often.
7. NASCAR stays in `WIP/` until the F1 path is done; the shared model would be laps, pit stops and caution flags.

**UI when ready:** pick a race and a field, run one race with a lap chart or 1,000 for finishing odds, with a strategy comparison.

## Elections

**Code:** `projects/elections-canada`.

**What exists**
- A Streamlit app that simulates Canadian federal election night: ridings on ideological axes, party positions, province leans, a Quebec boost for the Bloc, and an animated reveal on a pydeck map using the 2021 riding boundaries.
- `test.py`: a Monte Carlo balance check.

**Unfinished:** the constants are hand-set, the boundaries and results are from 2021 (an election has since happened), no polls or past results go in, no seat projection by region, and the README notes much of the code was AI generated and needs review.

**Changes needed before a UI**
1. Get riding-level results for 2019, 2021 and 2025 from Elections Canada (open data) and fit the preference model (party strength by province and riding type) rather than hand-setting leans; hold out one election to test.
2. Use the 2023 representation order (343 ridings), which the 2025 election used; the 2021 shapefile has 338.
3. Shrink the 18 MB shapefile to a simplified TopoJSON (about 1 MB) for the browser; keep the Python only for building it.
4. Port the model to TypeScript and replace Streamlit sliders with HTML inputs; keep the reveal animation.
5. Add national support inputs (a poll average) that map to riding results by uniform swing plus fitted regional movement.
6. Tests: seats sum to the total, replay by seed, a past election's seats reproduced within a stated error.

**UI when ready:** sliders for party support, a map that fills in as ridings report, and seat and win odds from many runs.

## College Football Grades

**Code:** `projects/cfb-grades` (`CFBD.ipynb`).

**What exists:** two SRS-style ratings (a least squares fit of capped margins with a 3 point home edge), a weighted combination scaled 50 to 100, and letter grades from A++ to F--.

**Unfinished:** it is a notebook with a key placeholder, with no tests and no comparison to the football model.

**Changes needed before a UI**
1. Move the code to `scripts/` and read the cached CFBD data (the key stays in the `cfbd_key` variable; only `cfbd_fetch.py` calls the API).
2. Compare it with the football power ratings and the AP poll model. If it adds nothing, keep only the letter grades as a display of the existing ratings.
3. Make the margin cap and home edge fitted rather than chosen (football fits them from data already).
4. Add it to the football Season page as a Grades tab. It does not need a page of its own.

## Football (for reference)

Built and deployed. Open work is in [features.md](../features.md): score-aware fourth downs, field position and down-and-distance effects on plays, and conference bias in game ratings. The tournament module above should also serve the football playoff so there is one bracket implementation.
