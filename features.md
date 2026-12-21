# College Football Dynasty Simulation Engine — Feature Roadmap

A phased, implementation-ordered roadmap for building a mathematically grounded, mobile-friendly College Football Dynasty Simulation Engine hosted via GitHub.

---

## Code Standards and Best Practices

1. All code should be as simplified as possible to ensure maximum readability for a human working on this project.
2. Code should be written modularly to allow features to be written individually in a drag and drop fashion. The logic and UI should have no codependence at all.
3. CFBD API is capped. Store all requested data to avoid duplicate requests. Ensure request breadth to reduce request count. Data should be loaded into the engine as a configuration, and no engine logic should ever use the API.
4. When using non-Python languagaes for simulation speed or the UI, apply these principles.

## High Priority Backlog
* **UI accessibility:** Text is currently too small to read comfortably. Larger base text and small labels, support for the device text-size setting and pinch zoom, good contrast on team colors, and comfortable tap targets.
* **Situation effects in the team ratings:** Down, distance, field position and score now shift every play (`data/context.json`, `docs/model.md`), but the same for every team. Team ratings are still fitted without them; refit them with the situation as an offset, and check whether teams differ in goal-line or long-yardage skill.
* **Selection committee ranking:** The playoff is seeded from the AP-style poll; the real committee ranks differently (it can be fitted to the real committee rankings the same way).
* **Bowl games:** Fill the roughly 36 other bowls from conference tie-ins and team selection; the New Year's Six bowls (all of them, with tie-ins) are already in.
* **Finishing drives (done, weak):** leverage ratings (`docs/model.md`, "Finishing drives") are in; out-of-sample gain is within the noise and the 2026 Bills are still underrated. Next: fourth-down aggression, turnover field position, and the compressed NFL rating spread.
* **NFL stat leaders too high in places (found Dec 2026, 30 simulated seasons per player file against real 2012-2025 leaders):** passing and receiving leaders are not high (sim #1 about 4,700 and 1,500-1,575 against real 4,963 and 1,874). Sack leaders are (sim 23-28, up to 42, against real 21): a star's real share of team sacks (up to 43%, already a lucky year) is multiplied by a team sack total that is also fitted from a lucky year. Rushing depth is high (sim #5 and #10 of 1,300-1,500 and 1,150-1,290 against real 1,264 and 1,105), from team rushing volume running 5% high on attempts and players who never miss games. To do: (1) shrink player usage shares toward average by the amount a first-half share predicts the second half (fit from the play-by-play), (2) extend the quarterback availability module (done for quarterbacks) to rushers, receivers and defenders (injuries trim the depth, not the sack leader), (3) look at the team rushing volume (`validate` shows attempts +5.2%, yards +3.0%).
* **NFL accuracy, found Dec 2026 (`evaluate.py`, NFL 2023-25, 577 games):** the "compressed spread" is mostly not a rating-scale problem (actual margin per model point 0.96 to 1.28, model spread 85% of the betting line's, scaling ratings up makes rms worse; a last-season prior, `--prior`, made it worse too: 13.31 to 13.57 in 2025). The line carries what the model lacks (actual = -0.09 x model + 1.24 x line). The one cause measured: a team starting a quarterback other than its earlier-weeks starter (about 26% of team-games) is worth -4.4 points against the model in each of 2023, 2024 and 2025 (leave-one-year-out rms 13.15 to 12.88; the line already prices about 2.3 of it). The quarterback ratings and an availability chain are now in (`docs/model.md`, "Quarterbacks and availability"), but passer pass skills explain little of that drop (oracle test: winners +1.6 to +4.2 points, rms unchanged, still -4.2 in changed-starter games; the rest is other injuries, play calling, rushing). Players phases 3 and 4 are in for receivers (`docs/model.md`, "Receivers": a small gain, rms 13.09 to 13.08, 13.03 to 13.01, 13.33 to 13.27 with the true absences; rushers showed no signal). The line and defense are done as far as the data goes (`docs/model.md`, "Line and defense": linemen showed nothing, defenders moved sacks and rush gains a little, and knowing who was out did not improve `evaluate.py`, so that chain is off). Next: test whether a direct per-game "first choice out" term fitted on the game results does better than the pass skills; then rest days (+0.3 points per extra day, weak) as a small term. Dome and division games showed nothing.
* **NFL version (started):** Playable from the main menu switch: game, power ratings, situation page and Season mode for 2002, 2007, 2013, 2018 and 2023 to 2026, with era overtime rules, NFL tiebreakers and a reseeded 12 or 14 team playoff (`docs/model.md`, "The NFL"). NFL TV windows and channels are modeled (`docs/model.md`, Broadcasts). Player names are built (`scripts/build_players_nfl.py`). Still to do: "Franchise" mode (the NFL's name for Dynasty), NFL-fitted late-game fourth downs, a check of the 2002 scoring gap (7.9% low), the tie rate (a little high), and the compressed gaps between teams (try the penalty shrinkage at 0.5 and rebuild the team files). More seasons are cheap to add: `python scripts/nfl_fetch.py`, `calibrate.py`, `build_teams.py`, `context_fit.py`, `build_season_nfl.py`, then add the year to `SEASON_YEARS` for the NFL in `src/web/main.ts` and `scripts/build_web.ts`.
* **Poll refinements:** (1) A conference champion that beat the other contender head to head should outrank a non-playing rival with a similar record (seed 514751021, 2026 cfp12: BYU 11-1 ranked above champion Colorado 12-1 and above Utah, who beat BYU, because the head-to-head rule only applies when the winner has the same or a better record). (2) An optional fitted unbeaten or no-losses term (seed 963320583, 2026 BCS: 11-2 Florida above 12-0 Notre Dame, caused by the fitted schedule and ranked-win terms). (3) Check the Big 12 order again after real tiebreakers are in.
* **Real conference tiebreakers:** Replace the naive standings rule with each conference's official procedure.
* **Late fourth downs (college):** The quarter 4 rules for a team that is behind by more than 3 (or tied or behind in the last 4 minutes) are still hand-written for college; the NFL's are fitted (`docs/model.md`, "Late-game rules"), so the same fit, plus onside kicks, two-point tries and early kneels, can be run on the CFBD plays.
* **NFL overtime and ties (walk-off kicks fitted Dec 2026):** early-down field goals when a kick ends the game are in (`docs/model.md`, "Late-game rules"); the simulated tie rate is 0.49% of games under the 2017-2024 rules against 0.33% real (0.79% under the 2025 rules; real 1 of 272). Left: overtime drives still punt 40% of the time against 32% real (the general punts +8% bias), and the kickoff spot that opens overtime was not checked. Also not fitted: spikes and hurry-up pace for the trailing team (real trailing teams get 6.4 snaps in the last 2:00 against 4.2, and score 2.5 points against 1.6 when down 4 to 8).
* **Scoring level:** With the situation effects, two average teams score about 4.7% fewer points than real FBS teams (24.8 against 26), mostly because passes are 2% short of real yardage and drives that start inside the 20 score more often than real ones.
* **Preseason poll accuracy:** Now roster talent, last season's final AP position and returning usage (Indiana fixed, Big 12 back in the top 25; 19 to 22 of the real top 25 on held-out seasons). Still about 3 SEC teams too many. Transfers and coaching changes could be added next; they also feed the Kalman uncertainty.
* **Players affect strength (players phase 6):** Names are cosmetic today. Treat the quarterback as the first player-level rating: a QB's absence or a backup starting lowers team strength and raises the Kalman variance (`features.md` shocks below), and later running backs, receivers and defenders follow. Needs per-player ratings fitted from usage and results, plus a depth chart that changes with injuries.
* **Defender usage and depth:** Tackles and sacks come from real 2026 defensive stats; 2011 has none, so its defenders are drawn from the whole roster by position group. Also missing: a depth chart (backups play only in blowouts in reality), punt and kick returners, and a fitted pass-rush versus coverage split for interceptions.
* **Big 12 bias:** Big 12 teams looked badly underrated in the season results (titles, playoff berths and top 25 places). The poll was the main cause and now has fitted SEC and Big 12 terms plus last season's finish in the preseason (SEC over Big 12 inversions down by about half; the real AP has none). Left: the game ratings still compress the power conferences against the Group of 6 (see Back Burner).


## Back Burner
* **Cross-conference team ratings:** The game ratings compress the power conferences against the Group of 6 in non-conference games (model minus betting line: SEC -5.1 and -4.2 points, Big Ten -3.4 and -6.0, Big 12 -2.9 and -4.9, Mid-American +6.1 and +6.5, in 2025 and 2026). Add a conference-level term to the team rating fit in `build_teams.py`, fitted from non-conference games, and check it with `scripts/evaluate.py` (needs play-by-play: `cfbd_fetch.py <year> --weeks 1 2 ...`, about 15 calls per season).
---

## Phase 1: Core Math & Simulation Engine (MVP)
* **Seeded Random Number Generator (PRNG):** Deterministic random seeds allowing exact game or season replays for debugging and sharing wild upsets.
* **FBS Team & Conference Data Schema:** Clean JSON dataset defining ~136 FBS programs with conference affiliations, stadium home-field values, program prestige, and baseline offense/defense/special-teams ratings.
* **Kalman Filter Team Rating System:**
  * Dual-state tracking per team: Estimated Team Strength ($\mu_t$) and Rating Uncertainty ($\sigma_t^2$).
  * Observable starting uncertainty priors ($\sigma_0^2$) derived from blue-chip recruiting ratios, returning production, and coaching continuity—making established powerhouses naturally resistant to overreaction while allowing roster-overhauled teams to adjust rapidly.
  * Weekly Kalman Gain updates using opponent-adjusted efficiency and Huber-capped margins to prevent rating ballooning.
  * Built (`src/season/kalman.ts`, `docs/model.md`): margin-based updates with hidden per-team strength draws; sigma0 from coach tenure, talent, new coach, turnover. Open: show beliefs in the web app, feed them to the polls, efficiency-based (not margin) updates, mid-season shocks.
* **Hybrid Two-Speed Game Simulator:**
  * **Drive-Level Engine (Background Games):** Fast possession-based state machine (~11–13 drives per team) resolving drives into Touchdowns, Field Goals, Punts, Turnovers, or Turnover on Downs for instant full-season simulations.
  * **Play-by-Play Markov Engine (Featured/Watched Games):** Snap-by-snap simulation tracking `Quarter`, `Clock`, `FieldPosition`, and `DownAndDistance` calibrated to realistic FBS averages (~5.6 yards/play, ~60% completion rate, ~6% sack rate, ~1.8% turnover rate).
    * **Markov-model:** Determine action (run, pass, punt, field goal) using probability tree from real data
    * **Yardage Distribution:** Play by play distribution of random yardage is real life accurate and dependant on both offensive and defensive data.
    * **Save play by play data:** Simple stats and play descriptions (e.g. QB #12 pass complete for 8 yards. Touchdown Alabama!)
    * **Situational dependent data:** Probabilities change based on game situation (distance to end zone, time, quarter, scoring margin, etc) based on real life data looking at play by play data trends.
  * **Simplified Clock & Tempo Modes:** Automated game-script tempo states (*Normal*, *Hurry-Up/Two-Minute*, *Chew Clock*, *Kneel Down*) plus high-leverage penalties (*False Start*, *Offensive Holding*, *Defensive Offsides*, *Pass Interference*) and situational fourth-down decision logic.
* **Season Scheduler & Postseason Structure:**
  * Automated conference and non-conference schedule generator.
  * Conference championship matchups with tiebreaker logic (head-to-head, conference record, point differential).
  * 12-team College Football Playoff (CFP) selection, seeding, and bracket resolution alongside traditional bowl games (including postseason opt-out/coaching-change variance adjustments).

---

## Phase 2: Mobile-First GUI & GitHub Hosting
* **Client-Side Web App Architecture:** Lightweight static web app (TypeScript/React or HTML/JS + Tailwind CSS) hosted on GitHub Pages for zero-cost, instant mobile browser execution.
* **Overall UI Theme/Design:** UI should be designed to be simple and clean. White, black, and team colors as backgrounds for scorebugs, stats, etc. Use tables for viewing statistics. Have placeholders to include team logos in appropriate places. Should be phone and tablet/desktop friendly (so vertical and horizontally scalable).
* **Save State Management:** Automatic browser `localStorage` persistence plus single-click `.json` export/import so dynasties can be backed up or moved between devices.
* **Mobile Dynasty Dashboard:**
  * Thumb-friendly Weekly Scoreboard with upset alerts and spread overperformance indicators.
  * Dynamic Top 25 Polls (AP/Coaches-style human poll + pure model power rankings) and Conference Standings.
  * Season Simulation Controls (*Sim Next Play*, *Sim Drive*, *Sim Game*, *Sim Week*, *Sim Full Season*).
* **Interactive Game Center & Box Scores:**
  * Full drive charts (`plays, yards, time of possession, result`) and scrollable play-by-play logs for featured games.
  * Live Win Probability chart highlighting key turning points and high-leverage plays.
  * Top-down statistical box scores attributing team yardage and touchdowns to key roster archetypes (QB1, RB1, WR1, WR2, Edge/LB1) for awards and stat tracking.

---

## Phase 3: Multi-Season Continuity & Offseason Loop
* **Roster Lifecycle & Attrition:** Annual class progression (Seniors graduate, top underclassmen declare early for the NFL Draft based on ratings and production).
* **Recruiting & Transfer Portal Engine:**
  * Offseason recruiting class generation weighted by Program Prestige, trailing win-loss record, conference tier, and NIL/facilities rating.
  * Transfer portal window redistributing breakout G6 players and buried blue-chip backups, directly feeding into next season's starting Kalman priors ($\mu_0, \sigma_0^2$).
* **Coaching Carousel & Shock Triggers:**
  * Automated firing of underperforming coaches and poaching of breakout coaches by bigger programs.
  * Mid-season or postseason coaching-change and QB-injury shock triggers that spike a team's Kalman uncertainty ($\sigma_t^2$) so the model rapidly re-learns their true strength.
* **Historical Dynasty Ledger:** Persistent multi-year archive tracking past national champions, Heisman winners, conference titles, coach records, and all-time upset logs.

---

## Phase 4: Broadcasting Allocation & Storytelling Engine
* **TV Network Draft & Broadcast Windows:**
  * Weekly network selection draft assigning matchups to broadcast tiers (*National 3:30 PM*, *Primetime 7:30 PM*, *Late-Night After Dark*, *Conference Network*, *Streaming*) based on combined team rankings, rivalry status, and market draw.
  * Subtle atmospheric modifiers for primetime/night environments (e.g., amplified home-field crowd noise and false-start probability).
* **Automated Storyline & News Feed Generator:**
  * Rule-based narrative triggers detecting breakout underdog runs, coach hot-seat pressure, turnover-heavy collapses, and win-probability miracles.
  * Weekly recap headlines and end-of-season award narratives (Heisman Trophy, Coach of the Year, Cinderella Team).
  * Record books, records being broken, team, conference, national

---

## Phase 5: "Play God" Commissioner Mode
* **Pre-Game & Season-Level Overrides:**
  * Manual editor to tweak any team's offensive/defensive rating, prestige, NIL tier, or Kalman uncertainty before or during a season.
  * Custom conference realignment editor and manual CFP bracket seeding override.
* **Live In-Game Intervention Controls:**
  * Ability to pause any play-by-play game and inject real-time conditions: weather shifts (heavy wind, rain, snow), momentum swings, crowd-noise penalties, or coach aggression sliders.
* **Custom Storyline Injector:** Built-in dynasty journal and headline creator allowing you to write and pin custom narratives, rivalries, or scandals directly into the league news feed.
