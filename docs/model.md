# The game model

## Flow

`createGame()` builds a plain-JSON `GameState`. Each `stepGame()` plays one snap
(or kickoff, or try) and returns `PlayEvent`s. Box scores and play text are
derived from the events, so a UI needs nothing else.

```
kickoff -> scrimmage -> (touchdown) -> try -> kickoff
                     -> punt / field goal / turnover / downs -> other team's scrimmage
```

## One play

A run or pass is a chain of yes/no questions, each answered with a real league
rate shifted by the matchup:

```
pass:  sack? -> interception? -> completion? -> 20+ yards? -> 8+ yards? -> fumble?
run:                                            12+ yards? -> 4+ yards? -> fumble?
```

The size answer picks which set of real plays the exact yardage is drawn from.

## Penalties

Five are simulated (`src/engine/penalties.ts`):

| Penalty | When it is checked | Enforcement |
|---|---|---|
| False start | before any snap | 5 yards |
| Offside | before any snap | 5 yards |
| Offensive holding | runs and passes | 10 yards |
| Pass interference | passes | defense: spot up to 15 and a first down; offense: 15 |
| Personal foul | runs and passes, instead of the play or added to it | 15 yards; a first down if on the defense |

A personal foul covers roughing, face mask, targeting and unnecessary roughness.

Rates are measured separately for home and road offenses, so road teams false
start more. Yardage near a goal line is half the distance, and a half cannot end
on a defensive penalty. Only accepted penalties are counted, and real plays they
replaced are left out of the ratings.

Each team also has two `discipline` ratings (`scripts/discipline.py`): how often it draws
flags as the offense (false start, holding, offensive interference and personal fouls) and as the
defense (offside, defensive interference and personal fouls). Every chance for a flag is compared
with the league rate for that chance, and the team's difference is shrunk toward zero by the amount
that best predicts later weeks. That amount is large: flag habits barely carry from game to game, so
most teams stay near average and the offense spread (0.11 in log-odds) is twice the defense's (0.05).
The engine moves the league rate for each flag by the rating of the team that would commit it.

Other penalties (delay of game, illegal formation, defensive holding and more)
are not simulated. For the five that are, the 2026 check gives 4.14 penalties for
37.3 yards per team, against 4.20 and 38.8 in real games.

## Ratings

Each team has one offense and one defense rating per question (`sack`,
`interception`, `completion`, `passExplosive`, `passGain`, `rushExplosive`,
`rushGain`, `fumble`). Ratings are z-scores: 0 is average, +1 is one typical
spread better, and positive is always good for that team.

`scripts/fit.py` fits them from every play of the season:

```
log-odds = league average + home field + offense effect - defense effect
effect   = talent weight x roster talent + what the team's own plays show
```

Adjusting for opponent comes from fitting all teams at once. The second part of
the effect is pulled toward zero, so a team needs evidence to move away from
what its talent suggests. The engine uses the fitted numbers directly; there
are no hand-set strength knobs.

## Finishing drives (leverage ratings)

Some teams score more than their yards say. Over seasons since 2012 (NFL) and 2021 (college), a team's points per drive
after controlling for yards per play and turnovers repeats from one half of a season to the other: split-half
correlation 0.26 for NFL offenses (0.41 for a full season), 0.08 for NFL defenses, 0.13 for college offenses (0.24) and
0.11 for college defenses (0.19). What carries it differs by league: third and fourth down conversions beyond what the
distance predicts are the most persistent piece in the NFL (full-season 0.46, college 0.32), while the college
residual also rests on the red zone (touchdowns per trip 0.32 against 0.19 in the NFL, field goal tries per drive 0.40
against 0.20). So both leagues get the same piece: for the skills in `LEVERAGE_SKILLS` (`scripts/fit.py`) each team gets a
second offense and defense effect that counts only on third and fourth downs and inside the opponent's 20, pulled
toward zero four times harder than the all-down effect. `build_teams.py` stores it as `leverage` (z-scores) and
`matchup.ts` adds it on those snaps; the two definitions of a leverage snap (`is_leverage` and `isLeverage`) must match.
The all-down ratings now describe the other snaps, so `scripts/calibrate.py` still fits without the leverage columns.

How much it helps: predicting NFL 2023-25 and college 2024-25 from earlier games only (`evaluate.py`, with and
without `--no-leverage`), points missed rms moved 13.08 to 13.10 (2023), 13.10 to 13.04 (2024), 13.39 to 13.31 (2025)
in the NFL and 16.04 to 15.99 (2024), 16.46 to 16.43 (2025) in college; winners picked and the Brier score are
unchanged within a game or two. That is inside the noise, so the piece is kept because it is principled and
never clearly worse, not because it is proven. It does not lift the 2026 Bills (rating +0.5, 15th, against a 12-2
record and +8.2 points per game): their extra scoring is not in these effects. Next ideas: fourth-down aggression
and field position from turnovers, and the compression of all NFL ratings (spread 3.0 points against 4.2 observed).

## Where the other numbers come from

| Decision | Source |
|---|---|
| Run or pass | Real rate for the down and distance, shifted by the team's pass tendency and the measured situation |
| 4th down | Real go rate by field zone and distance, moved by the score (fitted); then kick or punt by kick distance, moved by the score and distance; hand-written rules late |
| Yards, sacks, turnovers by situation | Fitted effects of down, distance and field position: see below |
| Field goals | Curves by distance fitted to real kicks: see below |
| Punts, kickoffs | Real distributions, shifted by each team's punting |
| Clock and timeouts | Measured by situation: see below |
| Home field | Fitted per question from plays; worth about 2.6 points |

Still set by hand: `twoPoint` in `data/tuning.json`, `SHRINKAGE`
in `fit.py`, the yardage thresholds in `playdata.py`, and late-game coaching
rules (going for two, late fourth downs, last-second field goals, and saving a
timeout when the half would run out on a scoring chance).

## Situation effects

Real plays differ by situation: a 3rd and 12 is often a sack or an interception, goal-line runs are stopped
more often than the average yard tables suggest, and fourth-down decisions depend on the score.
`scripts/context_fit.py` fits these from 2021 and 2024-26 plays and writes `data/context.json`; the engine adds them
to the team-rating shifts in `src/engine/context.ts`.

- **Down and distance:** each question (sack, interception, completion, explosive and ordinary gains, fumble) gets a
  log-odds effect for each of 4 downs times 6 distance groups, plus one for each of 12 field zones (logistic
  regression with a ridge penalty). The effects are centered so the newest season's league rates still hold.
  A question about a 20-yard gain is only read from plays with 20 yards to the goal line.
- **Goal line:** within 11 yards (runs) or 19 (passes) the end zone caps every gain, so each spot gets one extra shift on
  the gain questions, chosen so the model scores as often as real teams from that spot (a 1-yard run scores 66%, a 5-yard
  run 30%, a 10-yard run 13%). The shift for a 1-yard run is limited to -3: the short-gain table alone scores a little too often.
- **Fourth down:** the usual go rate for the field zone and distance gets a fitted effect of the lead (9 groups, quarters
  1-3 and quarter 4 separately) and a level. The choice between a field goal and a punt gets effects of the distance to go
  and the lead. The late-game hand-written rules still run first.

Effect on the diagnostic (`node scripts/situations.ts 4000 2026`, average teams): touchdowns per play from 1-5 yards out
fell from 59.8% to 46.5% (real 41.8%); drives starting inside the 20 scored touchdowns 65.6% of the time against 73.4%
before (real 51.9%); 4th and 16+ turnovers and yards per play on long downs rise toward real. Level checks moved
from points -3.1% to -4.7% against real averages (the goal-line scoring was too generous before); predictions on 2026
held-out weeks are marginally better (points missed 16.08 against 16.11, Brier 0.216 against 0.217).

## Kicking

Each team has two kicking ratings:

- `kicking` (quality): how often its kicks go in.
- `range`: how far it is willing to kick, measured from its kick-or-punt choices.

Two league curves are fitted against distance: the chance a kick is good, and the
chance a team that will not go for it kicks instead of punting. Range moves a
team along both, so a team with 2 extra yards of range treats a 52-yarder like a
50-yarder. Real teams differ by little (about 0.6 yards per rating point) and a
team's value only loosely carries from one season to the next. Punt records
spotted inside the 25 are data errors and are ignored.

## Clock management

`scripts/clock_tables.py` measures what real teams did in each situation, and
`src/engine/situation.ts` looks it up:

- **Rows:** time of game (Q1, Q2 by 2:00 and 0:40, Q3, Q4 by 10:00, 5:00, 2:00).
- **Columns:** score margin, except at the end of the first half, where field
  position decides what a team does.
- **Each cell:** pass tendency, chance of a timeout by either side, kneel rate,
  and the seconds used by runs, completions and first downs.

A play's seconds run from its snap to the next snap or kick, so time used by
reviews and the penalties that are not simulated is included. Kicks, incompletions, scores and timeouts
have their own timings, with shorter ones for the two-minute drill. Games whose
clock was recorded badly are left out of the timing.

Kneeling out a game is arithmetic on downs and the defense's timeouts.

Still short of real: in the last two minutes of the first half, simulated teams
run about 12% fewer snaps and get about 0.41 field goal tries and 0.43
touchdowns, against 0.50 and 0.49. Spikes are not simulated.

## How good is it?

`python scripts/evaluate.py 2026` rebuilds ratings before each week and predicts
that week. On 446 games from week 7 on:

| Measure | Model | Betting line |
|---|---|---|
| Points missed by (rms) | 16.1 | 15.0 |
| Winners picked | 66.1% | 71.5% |

- Gap size: real margins are 0.97 times the model's (1.0 is ideal).
- Spread: simulated margins vary by 15.1 points, real misses by 16.0. Most of the
  difference is uncertainty about how good each team is, which is not modeled.
- Heavy favorites are somewhat overrated in 2026.
- The model misses the line itself by 5.5 points on average. Compared with the
  line, it gives a little too much credit to roster talent and home field.

`SHRINKAGE` was chosen using 2026 games. 2025 was then run with nothing changed:

| 2025 holdout | Result |
|---|---|
| Points missed by (rms) | model 16.4, betting line 15.2 |
| Winners picked | model 68.6%, line 71.9% |
| Gap size | 1.09 |
| Favorite's chance, predicted vs real | 65/65, 75/72, 85/84, 94/92 |

Clock management was added after that run; with it, 2025 gives 16.4 points,
68.2% of winners and a gap size of 1.09. With penalties added as well, 2025
gives 16.45 points, 68.0% and 1.11; 2026 gives 16.05, 65.2% and 0.98.
Those figures are from the first four penalties; see `evaluate.py` for current ones.

League averages still come from each whole season.

## Power ratings

`src/engine/powerRatings.ts` rates each team as its expected margin against an
average team (the mean of every rating and tendency) on a neutral field, found by
simulating 4,000 games each with shared seeds. `scripts/build_web.ts` runs it for
the website, and skips it while the engine, team data and game count are unchanged.
The website page has a toggle for roster talent: with it off, the ratings come from
`build_teams.py --no-talent` (the talent starting point set to zero, nothing else changed).
These come from plays, not records, so a team's wins can run ahead of its rating.

## Seasons

`src/season/` plays a whole season. A season is plain JSON (`SeasonState`), so
saving it is trivial and a dynasty can be a loop over seasons with offseason steps
between them. Each way a season can differ is a separate piece, joined in a
`SeasonFormat` (`src/season/format.ts`):

| Piece | What it is | Now |
|---|---|---|
| Alignment | Conferences, divisions, and how each fills its title game | Real 2026, from `data/seasons/2026.json` |
| Schedule | A function that returns the regular-season games | The real schedule; a generator can replace it |
| Standings | Orders one conference from its games | Conference win %, then head to head, then margin, then a seeded draw |
| Ranking | Makes a poll of every team from the games so far and the polls before it | A model of the AP poll: see below |
| Postseason | A list of stages, each choosing its games from what has been played | Conference championships, Army-Navy (the scheduled week after them), then the playoff of the chosen format (BCS, 4, 8, 12 or 24 teams; 12 by default), seeded from the latest poll |

A season steps through one stage per week of the regular season, then the
postseason stages. Games are simulated with the seed `<season seed>:<game id>`.
A poll is made before the season and after every regular-season week and the
conference championships, and kept in the season (`polls`).

### The poll

`scripts/fit_ranking.py` fits a model of the AP poll to the real weekly AP top 25s
of 2022 to 2026 (`data/ranking.json`); `src/season/rankings.ts` runs it. A team's score is

```
score = talent weight x roster talent + (1 - talent weight) x results + last poll's position + conference term + championship term
talent weight = h / (h + games played)     (h = 4.4: talent counts 82% after 1 game, 42% after 6, 27% after 12)
results = win %, strength of schedule (opponents' roster talent), margin, the latest game,
          wins over teams ranked at the time, losses to teams that were not,
          losses squared (each further loss costs more than the one before)
```

The losses-squared term (-0.26 per loss squared) came from a simulated season (seed 514751021) in which 9-3 and 9-4 SEC teams
sat above a 12-1 conference champion from the Big 12, because strength of schedule and wins over ranked teams are linear and
the record term is not enough on its own. Fitted on the real 2022-26 polls, it improved held-out log-likelihood in four of five
seasons (for example 2026: -43.8 to -42.7) and the final poll's overlap with the real top 25 (22-23 to 22-24 of 25).

The preseason poll is fitted separately, from three things: roster talent, returning usage and where the team
finished last season (the year before's final AP poll, `lastFinal` in the season file, built by
`build_season.py`). Talent alone put 14 SEC teams in the preseason top 25 where the real AP had 9 or 10
and none from the Big 12 where it had 4, and missed teams that had earned their ranking the year before
(Indiana was #74 in 2025, #38 in 2026; the AP had them #20 and #6). With last season's finish the
preseason poll gets 19 or 20 of the real top 25 in each of five held-out seasons (16 to 18 from talent alone); the share of last season's usage that returns (`returning.json`, one CFBD call per season) lifts that to 19 to 22 and the held-out log-likelihood from -68.8 to -65.3 per poll. PPA % returning does about as well and adds nothing on top of usage. The SEC is still about 3 teams heavy. Last week's position carries a lot of
weight, because voters move teams slowly: a win barely moves a ranked team and a
loss drops it. The last three results terms were added because each one improved
predictions of a season the fit had not seen, with the same sign in both seasons.

The championship term (0.83, about two places) goes to the winner of a conference championship game once it is played. It is
fitted on the five real polls that follow a championship week (the likelihood gain is small, 3 points over those five polls, so it
is a small nudge, not a rule). Checked against real polls first: in 2022-26, a champion was ranked above a non-champion with 2 or
more extra losses in 86% of real top-25 pairs, and the model without the term did the same in 91%; the simulated seasons were
at 90% (2025) and 85% (2026) with the term, so champions were not under-rewarded. Many-season runs show 50 to 56% of champions outside the top 12,
which is mostly Group of 6 champions, as in reality.

Strength of schedule uses opponents' roster talent, not their win percentage. Win percentage
only measures how a team did against its own conference, so an unbeaten team from a weak
conference looked as strong as one from a strong conference; with it, a 13-0 Group of 6 team
reached #3 in simulated seasons. Talent carries conference strength, and replacing win-based
strength of schedule with it also predicted a held-out season better in both directions.
Over 40 simulated seasons a Group of 6 team now finishes in the top 10 in about a third of
them (70% before) and never in the top 4; real final polls had 2 to 4 in the top 25, and the
simulation averages 3.3.
The weights are fitted with a ranking likelihood (Plackett-Luce).

A head-to-head rule is applied after the scores, and is not part of the fit: when two teams
that played each other are ranked next to each other, the winner goes first if the loser's
record is no better (the same record, or the lower-ranked team's is better). It repeats until
no neighbors need swapping. It barely moves the numbers below (rank error 5.59 to 5.55 places in
2026, 4.29 to 4.28 in 2025) because real polls rarely break it, but it keeps simulated polls from
ranking a team behind one it beat.

A second rule of the same kind, `holdIdleTeams`, keeps teams that did not play in the latest stage in their
previous order relative to each other; only teams that played can pass them. The previous-poll term is a
feedback loop, so without this idle teams kept drifting for a week or two after a result, and the poll after
a stage with one game (Army-Navy) still moved about one top-25 team in four places or more. The real AP
reorders two idle teams in 1 to 2% of pairs; the model did in 8 to 14%, and now never does. It costs under
0.1 places of rank error against the real polls. Army-Navy is scheduled after the championship
week (`late-15`, from `build_season.py`) and is played after the championships, before the playoff.

`node scripts/rankcheck.ts 2026` replays the real results through it, the model
seeing only its own earlier polls. It gets 18 to 23 of the real top 25 right
(about 21 on average; 19 to 21 in the preseason), 6 to 10 of the top 10,
and is off by about 4.3 places on average in both seasons. Fitted on four seasons and tested on the
fifth, it scores about the same as on the seasons it was fitted to (`fit_ranking.py` prints that check).

The conference term is a number added to every SEC team's score (-0.14) and every Big 12 team's (+0.52) in the polls
after the preseason. Talent and schedule strength alone ranked the SEC too high and the Big 12 too low next to the
real AP: over 2022-26, each season predicted from a fit to the other four, the model put 12% more SEC teams in the top 25
than the AP did and 25% fewer Big 12 teams. The terms have the same sign in every one of those fits, and with them the
Big 12 gap is 3% and the SEC's 8%; likelihood is a little better and rank error about the same (4.22 to 4.28 places).
Terms for the Big Ten and ACC were about zero and are left out; the same terms did not help the preseason poll.
In simulated seasons an SEC team with 2 or more extra losses now ranks above a Big 12 team in 5 to 12% of top-25
pairs (9 to 20% before; the real AP: none), and above a Big Ten team in 2 to 4%. The SEC is still about 8% heavy
(10% replaying 2025-26) and ACC places run a little low.

The playoff is seeded from this poll. The real playoff uses a selection committee, whose
rankings differ from the AP; that is a separate ranking to build. The AP poll is never an
input to a game, only to who is chosen for the playoff.

- The 127 real FCS opponents keep their names, but all play with one combined FCS
  rating fitted from the FBS-vs-FCS plays (`fcs` in the team file).
- Conference championship games are not in the schedule; they are played between whoever
  finishes first. Ten conferences have one (top two, or the Sun Belt's division winners).
- The postseason format is a choice (`postseasonFormat` in `src/season/postseason.ts`: one description of the field and
  the bracket per format, which also drives the stages and the Playoff tab). **12 teams** (default): the five
  highest-ranked conference champions and the seven highest-ranked others, seeded by ranking. Seeds 5-12 play a first round
  on the higher seed's campus. The quarterfinals (Fiesta, Cotton, Peach, Rose) and semifinals (Orange, Sugar) follow the
  2026-27 sites; which seed plays in which quarterfinal bowl is a placeholder. **BCS**: the top two of the poll after the
  championship games play for the title. **4 teams**: the top four, 1 v 4 and 2 v 3. **8 teams**: five automatic
  bids for the best-ranked conference champions plus three others, seeded by ranking; quarterfinals on the higher seed's
  campus, then the Orange and Sugar bowls. **24 teams**: no conference championship games; the top 24 of the poll after
  the regular season, seeds 1-8 with byes, the first two rounds on campus. The field is picked by ranking in every format.
- Bowl week and semifinal hosts (`src/season/bowls.ts`). For 2014-2025 the semifinals are played in the bowls that hosted
  them that year in every format (for 2026 and earlier years, Orange and Sugar as a placeholder); the 12 and 24 team
  quarterfinals use the other four New Year's Six bowls. The BCS, 4-team and 8-team formats also play a bowl week
  (stage `bowls`) with the New Year's Six bowls that host no playoff game, before the semifinals (BCS: the title game).
  Teams in the bracket or title game are unavailable. BCS tie-ins: Rose = Big Ten champion v Pac-10/12 champion, Sugar =
  SEC champion, Orange = ACC (or Big East) champion, Fiesta = Big 12 champion, each paired with an at-large team; a
  champion already in the title game is replaced by an at-large team. CFP tie-ins: Rose Big Ten v Pac-12, Sugar SEC v
  Big 12, Orange ACC v Big Ten, SEC or Notre Dame, the rest at-large; a tie-in takes the best-ranked team of its
  conferences if ranked in the top 25, otherwise the best-ranked team left. The best-ranked Group of 5 champion is
  guaranteed a bowl (BCS: only if ranked 12th or better), and no conference sends more than two teams to the
  BCS bowls and title game. The tie-ins are hand-set rules, not fitted.
- Real scores are ignored: every game is simulated, though the ratings were fitted from the
  same season.

The web app's Season page (marked beta) starts with a choice.

- One season, played straight through or week by week. Its tabs are Games, Polls, Standings,
  Stats, Teams and Playoff. Games lists a week's games as color boxes, best teams first: the order
  uses the full 138-team poll from before that week, so the ranking decides the order even
  below the top 25. A dropdown filters to the top 25 or one conference and another goes back to
  earlier weeks. Opening a played game replays it from its seed (`season seed:game id`), which
  gives the same game with its box score and plays. Week by week, ticking games on the coming
  week and advancing plays them live one at a time, then simulates the rest. Polls picks the
  week, Standings the conference, and the playoff tab draws the bracket
  of the chosen format (set on the Season menu), each game beside the games that feed it with connecting lines and the champion
  at the end, and shows the projected field until the championship games (or, in the 24-team format, the regular season) are over.
- Stats ranks teams by category nationally and within a conference, and shows one team's
  numbers with their rankings. Categories are per-game team numbers from each game's box score
  (`src/season/stats.ts`). Player statistics come from the real names layer (see Players).
- Teams (`src/web/teamPage.ts`) is one team's page: overall and conference record, conference place and
  poll rank up top, then Schedule (results open the game), Roster (names with season lines), Stats and Poll
  history. Clicking a team in the scorebug of a replayed game (the game summary) opens it; the boxes on the Games and Playoff tabs open the game.
- Many seasons run in parallel workers without box scores. Each season is boiled down to its
  champion, finalist, playoff field, final top 25, conference champions and records
  (`src/season/aggregate.ts`), and the results show title, final and playoff odds, top 25
  and top 10 odds with average place, and average conference records.

Not built: a selection committee ranking for the playoff, bowl games for everyone else, real tiebreaker lists, a schedule generator,
polls, and game and broadcast slotting.

## Season records

`node scripts/season.ts <year>` and the last line of `evaluate.py` check whether
win totals spread like real ones. Real records vary somewhat more than simulated
ones (surprise 1.23 in 2025 and 1.12 in 2026, where 1.0 is right), because without the hidden
strength draws every game is simulated with the same fixed team strength (see Team strength beliefs).

All game-to-game variation comes from the plays, kicks and coaching decisions;
there is no per-game "form" modifier. After changing anything, run `evaluate.py`,
`npm run validate` and `npm run matrix`.

## Team strength beliefs (Kalman filter)

`src/season/kalman.ts`. Each FBS team has a belief about its strength: a mean in points against the average FBS team on a
neutral field, and a variance. `scripts/fit_strength.py` fits the starting beliefs for 2022-26 into `data/kalman.json`
(the season files carry the year's `strength`) and the filter's settings.

* **Mean prior:** last season's realized strength, the average of the last four seasons, roster talent, returning usage,
  net transfer-portal movement, a new head coach and a new FBS team. Error rms 5.5 points against 6.5 from last season alone.
* **Variance prior (sigma0):** log-linear in standardized factors, with signs fixed in advance. What data supports: coach tenure
  (long tenure = steadier), roster talent (deeper = steadier), a new head coach, roster turnover and a new FBS team (all less
  steady). Returning production and past inconsistency fitted to zero: once tenure and talent are in, they do not predict how far
  a team lands from its prior. Georgia has the smallest sigma0 in 2026 (1.95 points, median team 4.0); in 2022-25 it is
  within the three smallest, with Clemson (Swinney's tenure) about equal. Held-out likelihood improves only slightly over a
  constant variance, so treat the spread among mid-sized sigma0 as weak and the ends (steady blue bloods, new coaches) as real.
* **Update after each stage:** innovation = margin minus the expected margin (strength gap plus home edge), clipped at 28 points
  (Huber); gain = own variance / (both variances + 166.5); mean moves by gain x innovation, variance falls by gain x own
  variance, then 6 points^2 of drift is added. FCS opponents are a fixed belief and never updated. On real 2022-26 games this
  predicts margins with rms 17.0, against 18.2 for the preseason beliefs held fixed.
* **In the simulation:** `createSeason` draws each team a hidden strength shift ~ N(0, sigma0 x drawScale) in points, applied as an
  equal move of every offense and defense rating (`src/engine/strength.ts`; 11.4 points per unit, from `scripts/strength_scale.ts`).
  The filter only watches games, so `season.beliefs` shows what a fan would believe at that point. drawScale 1.0 was chosen so
  the spread of win percentage matches 2025-26 (sim 0.186-0.193 with no draws, 0.209-0.215 with them, real 0.204-0.224).
  Beliefs start about 6.7 points from true strength and are about 4.8 by week 7. Part of that start error is that the
  engine ratings are fitted to the real season, which the preseason prior does not know.
* Not yet used: the polls ignore the beliefs, and the web app does not show them. Coaching or injury shocks that raise a
  team's variance mid-season are in `features.md`.

## Players (names only)

`src/players/`. A game is simulated with teams, as always; afterwards `attributePlays` walks its events and draws who ran,
threw, caught, tackled, sacked and kicked, from weighted lists in `data/players/<year>.json` (`scripts/build_players.py`).
The draw uses its own random stream (the game seed plus ":players"), so scores are unchanged and a replay from the seed brings
the same names back (tested). Weights: passers, ball carriers and pass catchers by the real season's usage shares
(`usage.json`; for 2011 from season carries, receptions and attempts), defenders by real tackles and sacks (`defense.json`).
The starting quarterback (most pass usage) takes every snap of a game unless he is out (5.5% of games, chosen so the share
of passes thrown by non-starters matches the median 2026 team) or his team leads by 35 in the third quarter or 21 in the fourth;
the backups then share the snaps by their usage. He is never out for a conference championship or playoff game (`starterMayMiss`),
and a quarterback who is not in the game does not carry the ball either. Player lines (`playerBox`) add up to the team box score
(tested), the season keeps them per game (`GameRecord.players`) and the Stats tab ranks and lists them. Names only: a player's
absence does not change a team's strength (players phase 6 in `features.md`), except for NFL quarterbacks, below.

## Quarterbacks and availability (NFL, players phases 1 and 2)

**Ratings (`scripts/fit_qb.py`, `src/engine/quarterback.ts`).** The NFL play files name the passer of every pass play
(`nfl_fetch.py`, with `passers.json` for full names). One ridge logistic fit over the ten seasons up to the target season, for
sacks, interceptions and completions, has a column for each offense team-season, each defense team-season and each quarterback,
so a passer who changes teams is told apart from his line and receivers. His column is penalized (`RATIO`: 0.5, 2 and 1 times the
team penalty, picked by fitting before week 10 and scoring the pass plays after, 2023-25); big gains and yards per catch showed no
passer effect there, so he only moves those three. The team's ratings stay as fitted, because they describe its usual mix of
passers; each team file lists up to three passers with at least 20 dropbacks, most used first, each with his own z-scores, and
a league-average replacement (the mean of the backups) last, who stands in for anyone not listed. `withQuarterback` moves the
team by how far the chosen passer is from the dropback-weighted mix, so playing the usual mix gives the team as rated.

**Does it help?** (`evaluate.py <year> --oracle-qb`: who really threw most that day, ratings from earlier games only.) Winners picked
rose 4.2, 1.6 and 2.1 points in 2023-25 (59.9 to 64.1, 68.9 to 70.5, 62.0 to 64.1); rms went 13.10 to 13.10, 13.04 to 12.93
and 13.31 to 13.34, Brier unchanged. Scaling the effect up (`--qb-weight` 2 and 4) made rms worse (weight 4: 13.45, 13.51, 13.89), so
the fitted size stays. The 4.4-point drop for a changed starter noted in `features.md` is still there afterwards (about 4.2 in
2025): passer pass skills explain little of it; the rest is other injuries, play calling and rushing, which this does not model.

**Availability (`scripts/fit_availability.py`, `data/nfl/availability.json`, `src/season/quarterbacks.ts`).** A game counts as
missed when the season's most used passer threw under 30% of his team's dropbacks in it. Over 511 team-seasons (8,182 games) he
missed 15.3%; a chain fits the runs: a 5.4% chance of missing a game after playing the one before, 73% of missing the next
too (long-run 16.6%). `Config.availability` carries the two numbers. Each season game draws, for each team and round, whether the
first choice is out (a chain seeded by the season seed and the team, so a replay has the same answer); the team then plays with his
backup (the next listed passer, else the replacement) and `GameRecord.quarterbacks` and the play names say who. The power
ratings page and the Kalman filter still use the team as rated. Simulated season records barely widen (win% standard deviation
0.183 to 0.185 in 2024, 0.176 to 0.177 in 2025; real 0.184-0.193): the passer ratings are small, and the line, defense and
other positions are the next phases.

## Receivers (NFL, players phases 3 and 4)

**Ratings (`scripts/fit_player.py`, `src/engine/receivers.ts`).** The NFL play files now name the intended receiver of each pass
(`target`) and the carrier of each run (`rusher`, scrambles left out), with `carriers.json` for names and positions. The same ridge
logistic as the passers' (offense and defense team-seasons, the passer as a control column, and a column for each player) was
tested by fitting before week 10 and scoring the later plays, 2023-25 (`python fit_player.py <year>`). **Receivers carry a clear
signal**: log-loss on later plays beat the same fit without them for completions, big gains and yards per catch in every year (2025:
completion 0.6324 to 0.6224, big gain 0.4378 to 0.4275, gain 0.6944 to 0.6789; the best penalty was 0.25 times the team's, 0.1 and
0.5 close), but not for interceptions. **Rushers carry too little** (rush gains moved by 0.0015 in 2024 and 2025 and by -0.0001 in 2023, big runs and fumbles by less
than that), so they are not rated. A receiver's rating mixes talent with role (a deep threat catches less and gains more); that is what moves the
team when he is out. Each team file lists up to five receivers with at least 20 targets (`share` of the team's targets, his
z-scores on `completion`, `passExplosive` and `passGain`), then a league-average replacement (the target-weighted mean of
everyone unlisted). `withoutReceivers` moves the team by -share x (his rating - the replacement's) for each one who is out, so a
full-strength team plays as rated.

**Does it help?** (`evaluate.py <year> --oracle-receivers`: listed receivers with at least three expected targets and none that
day are left out, ratings from earlier games only.) Rms 13.09 to 13.08 (2023), 13.03 to 13.01 (2024) and 13.33 to 13.27 (2025);
winners picked 59.4 to 59.4, 68.9 to 69.4 and 62.5 to 62.5. Twice the fitted size (`--receiver-weight 2`) did better in each year
(13.07, 12.94, 13.22; winners 58.9, 70.5, 64.1), which says the ridge shrinks them a little too much; it was not tuned on these
games, so the fitted size stays. The gain is small, like the passers': most of what a missing starter costs is not in the pass
skills.

**Availability (`scripts/fit_availability.py`, `src/season/receivers.ts`).** The same two-state chain as the quarterback's, pooled
over each team's five most targeted receivers (19,826 player-games): he missed 10.0% of the games where his share said he would be
targeted about three times, with a 5.7% chance of missing a game after playing the one before and 53% of missing the next too
(`availability.json`, `receivers`). Each season game draws it per receiver from `${seed}:rec:${team}:${receiver}`, plays the team
without the missing ones, keeps their names in `GameRecord.receiversOut` and keeps them off the play-by-play names. Simulated
2024 records are unchanged within noise (win% standard deviation 0.185 without, 0.182 with; real 0.184-0.193).

## Line and defense (NFL, from the participation lists)

**Data.** nflverse says who was on the field for every play from 2016 to 2025 (`nfl_fetch.py` writes `participation.json`: players
with their positions and names, and the offense and defense of each play). With it the plays of 2016 and 2020-22 were fetched too,
so the passer and receiver fits now see ten seasons for 2025 (their ratings and the evaluation numbers above did not move).

**Ratings (`scripts/fit_lineup.py`).** The same ridge logistic as the receivers', with a column for every offensive lineman or every
defender, switched on in each play he is on the field for, beside the team-season columns and the passer. Tested by fitting before
week 10 and scoring the later plays, 2023-25, with the players really on the field (`python fit_lineup.py <year>`):
* *Offensive line:* nothing. Sack, rush gain, big run, completion and gain log-loss was worse with the linemen in for most years and
  penalties, and better in at most two of three years for sacks.
* *Defenders:* small gains on three questions only, at a heavy penalty (8 to 16 times the team's): sacks (2023-25 log-loss 0.2524 to
  0.2515, 0.2493 to 0.2491, 0.2487 to 0.2485), rush gains (0.6849 to 0.6843, 0.6877 to 0.6852, 0.6867 to 0.6852) and, barely, big runs.
  Interceptions, completions, yards per catch and big catches got worse with defender columns (more columns than the data can pin).
  The effects are small (standard deviation 0.3 team standard deviations for sacks and rush gains) and so are the gains, about a
  twentieth of the receivers'.
* Team files from 2018 on list each team's nine most used defenders (at least 200 snaps; `share` of the team's snaps, z-scores on
  `sack`, `rushGain` and `rushExplosive`) and a replacement; `withoutDefenders` and `src/season/defenders.ts` play and draw them the
  way the receivers are (the chain, `fit_availability.py --defenders`: 8.3% of games missed, 4.6% to start a run and 53% to continue).

**Does it help?** (`evaluate.py <year> --oracle-defenders`: listed defenders on the field for under 10% of their team's snaps are
left out; the team files are fitted before each week.) No. Rms 13.33 to 13.34 (2025), 13.03 to 13.03 (2024) and 13.09 to 13.11
(2023); winners picked 62.5 to 63.5, 68.9 to 70.5 and 59.4 to 59.4; twice the size gave 13.34 and 62.0% in 2025. So the shipped
`availability.json` leaves the defender chain out (the ratings stay in the 2018-2025 team files and the plumbing is tested, so
`python fit_availability.py --defenders` switches it on); simulated records are unchanged either way (win% standard deviation 0.179
and 0.180 in 2025). Most of what a missing defender costs a team is not in these three skills.

**Not done:** the line (nothing to rate), the 2026 season (no participation lists yet, so its team file has no defenders), and the
college side (no lineups there). Rushers showed nothing to rate in the receiver test.

## The NFL

The same engine plays the NFL (`LEAGUE=nfl` for the Python scripts, `data/nfl/` for the files, a league switch on the web main menu). Only the data and the rules differ.

**Data.** `scripts/nfl_fetch.py` downloads nflverse tables (play by play, schedules, teams, logos) and writes them in the shape of the CFBD files, so `fit.py`, `calibrate.py`, `build_teams.py`, `context_fit.py` and `evaluate.py` run unchanged on `data/raw/nfl/`. The play text is synthesized ("pass complete", "sacked", "punt for N yds"); penalties come from nflverse's penalty columns. A team's id is the slug of its current name, so a franchise keeps one id across moves; the name and abbreviation shown are those of the season. Seasons built: 2002 (32-team realignment), 2007, 2013, 2018, 2023, 2024, 2025 and 2026 (partly played). Each older season is fitted on its own year plus the two next to it (`context-<year>.json`); 2023 on uses one pooled file.

**Rules per era** (`data/nfl/rules.json`, `Config.rules`, `src/engine/types.ts`). Overtime is timed, opened by a kickoff to a random receiver: sudden death from 1999, modified (a field goal on the first possession does not end it) from 2010 in the playoffs and 2012 in the regular season, ten minutes from 2017, both teams guaranteed a possession from 2022 in the playoffs and 2025 in the regular season. A regular-season game can end tied; a playoff game plays on. The extra point is from the 15, the two-point try from the 2.

**Seasons.** Standings use the NFL tiebreakers (`src/season/nflStandings.ts`: head to head, division record, common games, conference record, strength of victory, strength of schedule, net points, then a seeded coin flip; when a step splits a tied group the rest start again). The playoff has 14 teams from 2020 and 12 before, with byes for the top seed(s) and reseeding every round (`nflPostseason.ts`, a bracket slot can pick "the Nth best seed among the winners of these games"). There is no poll and the pages show no rankings (the NFL has none): the filter's belief about each team (`nflFormat.ts`) is only used inside the model, fitted on 1999 to 2026 schedules (`scripts/fit_strength_nfl.py`).

**How good is it?** 2024 against real NFL averages: points -2.8%, plays +3.1%, passing yards +1.0%, rushing yards +4.3%, punts +4.1%. 2002 scores 7.9% low (the open question below). Overtime shows up in 3.6 to 6.4% of games; regular-season ties are 0.3% (2002) to 1.4% (2025), which may be a little high (not yet checked against the real tie counts). Predicting 2024 from earlier games only (`scripts/evaluate.py`, 193 games): points missed rms 13.1 against 12.2 for the betting line, winners picked 68.9% against 73.1%, Brier 0.211. The model's gaps between teams are too small (the actual margin is 1.28 points per model point); halving the penalty shrinkage brought that to 1.04 but picked fewer winners (66.3%), so it was left alone.

**Broadcasts** (`src/season/broadcast.ts`, `data/nfl/broadcast.json`, `scripts/fit_broadcast.py`). Each regular-season game gets a TV window and channel when its week is shown, drawn from the season seed and the week so it repeats exactly. (1) A priority per game: the two teams' win percentage going in (their believed strength counts as 4 games), the weaker team's win percentage, each team's brand, plus noise. The weights and the brand values are fitted by a logistic regression of "was in a Thursday, Sunday night or Monday night window" on those, using the real 2012 to 2025 schedules, newer seasons counting more. (2) The slots take turns picking in a random order that favors Sunday night (weight 5), the 4:25 window (3), Monday night (2), Thursday night (1.2) and the 4:05 window (0.6); each takes the best games it may show. The number of games per window is the real average of the era. The Week 1 Thursday opener always picks first. (3) In the last week the priority is what the game decides (a top-two division matchup, a team on the playoff line) and the late windows take those. (4) CBS shows AFC games and FOX NFC games, an interconference game goes to the visitor's network, one of them has the 4:25 doubleheader each week and the other the 4:05 games, and a late window may cross-flex up to two games inside the other conference. The rest play at 1:00 on their own network, except a home game of a Pacific time team (Seahawks, 49ers, Rams, Chargers, Raiders), which would start at 10:00 AM for them and goes to 4:25 (the doubleheader network) or 4:05 (the other one) instead, and in the playoffs swaps out of the 1:00 window; neutral-site games (when the era had international games) open the day at 9:30 AM. Prime time networks follow the era (NBC Sunday night and ESPN Monday night from 2006, Prime Video Thursday from 2022). Playoff games get windows by priority (the better games later) and the AFC on CBS, the NFC on FOX, with the conference championships at 3:00 and 6:30 and the Super Bowl at 6:30. Set by hand, not fitted: the slot pick order, the stakes bonus, the cross-flex limit; Thanksgiving, Christmas, Saturday games in the last week and the old Thursday and international one-offs are not modeled, and pre-2022 Super Bowl channels are approximate. The window and channel show at the bottom right of the scorebug and on each game box, the Games tab lists a week by kickoff, and games picked to watch play in kickoff order (`byKickoff`). The playoff schedule: wild card Saturday 4:30 and 8:15, Sunday 1:00, 4:30 and 8:15, Monday 8:15 (the 12-team era, until 2019, had four games on Saturday and Sunday), divisional Saturday and Sunday (4:30 and 8:15, then 3:00 and 6:30 from 2020), conference championships Sunday 3:00 (AFC, CBS) and 6:30 (NFC, FOX), the Super Bowl Sunday 6:30.

**Player names and logos:** `scripts/build_players_nfl.py` builds `data/nfl/players/<year>.json` from the play-by-play and nflverse rosters (same shape as the college files; passers are QBs only). Logos are the ESPN transparent PNGs, trimmed to the artwork and fitted in a 256 px square by `fetch_logos`, with ESPN's dark-background version (`-dark`) for dark team colors, picked like the college ones.

**Shareable pictures:** the game, series and situation pictures are shared with college (a tie reads "Tie"); `nflSeasonCard` in `src/web/share/cards.ts` draws the NFL season (bracket, division standings by conference, leaders, highlights) and the many-seasons picture shows Super Bowl and conference title shares.

**Late-game rules** (`scripts/lategame_fit.py`, `data/nfl/lategame.json`, `Config.lateGame`, `src/engine/lategame.ts`; NFL only, college keeps its hand-written rules). Fitted on 2012-2026 play-by-play (ten seasons with plays):
* *Fourth downs in the fourth quarter and overtime:* the hand-written "trailing teams must go" rules are replaced by log-odds shifts on the usual go and kick chances, one per (time left: 0:40, 2:00, 5:00, 10:00, 15:00, overtime) x (lead bucket of `context.json`). Each cell is a one-dimensional ridge fit (a Newton step runs away where a cell is all one way). Real teams in the last five minutes go for it 39% of the time (not always) and punt 39%; the sim now gives 38% and 41% (2:00 to 5:00 left) and 52% and 31% (under 2:00; real 51% and 26%).
* *Two-point tries:* the chance by lead after the touchdown and part of the game (first three quarters, fourth quarter over 5:00, last 5:00 and overtime), pulled toward the rate for that lead in all phases. It reproduces the chart (down 2, 5, 10, 13 and up 1 go; up 6 never), and also the first-three-quarters tries the hand rule never made. Tries per game 0.36 (real about 0.3).
* *Onside kicks:* a team that trails after the other scores kicks onside by deficit and time left (over 90% when down 1 to 8 under 2:00, about 15% when down 9 to 16 over 5:00); 9.1% are recovered (since 2018), and the ball is spotted at the fitted quantiles (kicking team near its own 47 after a recovery). Events carry `onside` and are described in the play text. Before this, a trailing team could never get the ball back by kicking.
* *Early kneels:* a team that has the game won in the last five minutes kneels before the clock arithmetic of `canRunOutClock` requires it, as real teams do (46% of snaps in the last 2:00 when up 17 or more, 6% when up 4 to 8); kneels per game 1.9 (real 1.55).
* *Result:* the decisions now match the real tables, but the outcome the user would notice, how often a team that trails late comes back, is still too low (trailing by 1 to 3 at 2:00 wins 27% against 35% real; by 4 to 8, 12% against 14%; by 9 to 16, 0.2% against 0.6%; at 5:00 32%, 15% and 2.7% against 38%, 18% and 3.8%; from 10:00, 4 to 8: 19% against 22%, 9 to 16: 5% against 8%), about where the hand-written rules left it (28%, 13%, 0.3% at 2:00). Real trailing teams get 6.4 snaps in the last 2:00 and score 2.5 points when down 4 to 8; simulated ones get 4.2 snaps and 1.6 points, with the same completion rate and yards per attempt, so the gap is in how long drives live (few simulated fourth downs are short: 8% are fourth and 1 against 12% real) and in pace, not in the decisions. `evaluate.py` is unchanged within noise (rms 13.11, 13.05, 13.37 against 13.10, 13.04, 13.31). Average-team points fell 1.0% (22.32 to 22.09 against real 23.0) and punts rose 4% (3.88 to 4.05, real 3.72), because trailing teams now sometimes punt as real ones do. Not fitted: spikes and hurry-up pace.

* *Overtime kicks (walk-off field goals):* real teams do not always wait for fourth down in overtime. When a made field goal would end the game (the kicker is tied, or down less than 3, and overtime is sudden death or both teams have had the ball) they kneel and kick on first to third down: inside the 25 they kicked on 20%, 33% and 47% of first, second and third downs (51 early kicks in 393 snaps in range, 2012-2026; beyond 35 yards almost never). Those kicks were 19 of the 52 field goals in regular-season overtimes 2017-2025, and the simulation only kicked on fourth down (or in the last 8 seconds of the fourth quarter), so it risked a sack, turnover or penalty on the way that real teams skip. `walkOff` in `lategame.json`, `walkOffKickChance`, and `fieldGoalEndsGame` in `playcall.ts` (the same rule as `decides` in `game.ts`); the last-8-seconds kick now applies in overtime too. Overtime that ties (2025 rules, 12,000 games between random teams) went from 18.4% of overtime games to 15.2%, and overtime drives end in a field goal 21% of the time (was 15%; real 27%). Under the 2017-2024 rules the simulation ties 0.49% of games against 0.33% real (8 ties in 2,443 regular-season games 2017-2025); under the 2025 both-teams-have-the-ball rule 0.79% (real 1 of 272 in 2025). The earlier "ties are 0.8% against 0.24% real" came from comparing the 2025 rules with all years. `evaluate.py` and `validate` are unchanged within noise (rms 13.09, 13.03, 13.33; points 22.12, punts +8%).
* *Still differs in overtime (81 regular-season games with plays, so standard errors are 4 to 5 points):* drives end in a punt 40% of the time against 32% real (the general punts +8% bias), real first drives score a touchdown 28% against 23%, and the overtime clock matches under the 2017-2024 rules (388 seconds used against 391; 433 under the 2025 rules). The start of overtime (kickoff spot) was not looked at separately.

**Not done for the NFL yet:** the situation page uses college wording, and the draw (tie) scale of the Kalman filter (0.7) is a guess.

## Not modeled yet

In rough order of how much they are likely to matter:

1. The other penalties (delay of game, illegal formation, defensive holding).
2. Spikes and running out of bounds on purpose.
3. Blocked kicks, onside kicks, fakes.
4. Individual players affecting results: names exist, but no ratings, depth charts or injuries yet.
5. Weather, momentum, coaching personalities beyond fourth-down aggression.
6. Situational team skill the play ratings miss. In 2026 Utah went 12-0 against FBS teams where the model
   expected 8.1 wins: they converted 51% of third downs against an expected 42%, and opponents converted 33% of
   fourth downs against an expected 46%. First check whether such over-performance carries from early to late
   in a season; if it does, fit it as a rating.

## Known simplifications

- One season of data (2026). Ratings ignore previous seasons.
- The yard tables do not change shape by down, distance or field position; only the chances of each tier do (see Situation effects), plus the goal line cutoff.
- Two-point and extra point rates are fixed values in `tuning.json`, not measured.
- A safety's free kick always gives the receiving team the ball at its own 40.

## Situation page

`GameStart` (`src/engine/types.ts`) lets a game begin mid-way: quarter, clock, score, timeouts, and either a kickoff to a side or a side's offense with the ball at a given down, distance and spot (`start` in `GameOptions`, also passed through `simulateSeries`). The web app's Situation page (main menu, last item) fills one in and plays the rest of the game 5,000 times in the worker. Only the rest of the game is simulated, with the team ratings of 2026, no injuries or in-game information, so a lead is worth what the model's scoring rates say it is.

## Shareable pictures and the Heisman model

Every result screen has a "Share as picture" button (`src/web/share/`): one game (score, quarters, team stats, top performers), many games, a situation (its starting state, win odds, margin distribution), a finished season (playoff bracket, conference champions, final poll, Heisman finalists) and many seasons (title odds, playoff and poll results, conference titles). `canvas.ts` draws panels 1080 px wide with the ratio setting the height (3:4 tall by default; also 4:5, 1:1, 9:16 and 4:3). Panels are stacked in priority order; if they are a little too tall they are all squeezed (down to 72%), otherwise the lowest-priority ones are left out. A last "flex" panel (`FlexPanel` in `canvas.ts`) takes whatever room is left: the game's scoring plays (full, one-line, or, when even that is too tall, as many as fit: the first, the last, then the biggest by points and yards, with a count of the rest) and the season's poll places 11-25; taller pictures also get season leaders and highlights (biggest upset, highest-scoring game, unbeaten teams). The preview dialog shares the PNG with the device's share sheet when the browser can, and always offers a download.

The Heisman model (`src/season/heisman.ts`) is naive and hand-set: production = 0.04 per passing yard, 4 per passing touchdown, -3 per interception, 0.1 per rushing or receiving yard, 6 per rushing or receiving touchdown, and for defenders 2 per sack, 5 per interception, 0.15 per tackle; it is multiplied by (0.5 + win share) of the team and by 1.3, 1.2 or 1.1 for a final poll place in the top 3, 10 or 25. Only games before the playoff count (voting is before the bowls), and it needs player lines, so seasons without player data show no finalists. The shares shown are each finalist's share of the finalists' points, not a vote forecast.

## Drive chart

Live games show the latest 8 plays as bars on a field (`src/web/driveChart.ts`), newest at the top, with no text: the home team's goal line is on the left, the away team's on the right, and each bar runs from the snap to where the play ended. Offensive plays are in the team's color; kicks (kickoffs, punts, field goals) are in a tint of its main color and plays that end in a turnover in its alternate color (the alternate color on file from CFBD, as is). Before every kickoff after the opening one a row shows the score after the try, centered at midfield (home team first, like its end zone), in place of a play. Penalties are striped, plays with no gain are a small mark. When the last play is on the screen the chart adds a row with the final score and FINAL, and the timing controls give way to a Finish game button; it replaces the live page with the summary of a finished game (stats, then the play by play by drive).
