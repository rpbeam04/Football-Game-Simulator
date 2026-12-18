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

## Where the other numbers come from

| Decision | Source |
|---|---|
| Run or pass | Real rate for the down and distance, shifted by the team's pass tendency and the measured situation |
| 4th down | Real go rate by field zone and distance (quarters 1-3), then kick or punt by kick distance; hand-written rules late |
| Field goals | Curves by distance fitted to real kicks: see below |
| Punts, kickoffs | Real distributions, shifted by each team's punting |
| Clock and timeouts | Measured by situation: see below |
| Home field | Fitted per question from plays; worth about 2.6 points |

Still set by hand: `twoPoint` in `data/tuning.json`, `SHRINKAGE`
in `fit.py`, the yardage thresholds in `playdata.py`, and late-game coaching
rules (going for two, late fourth downs, last-second field goals, and saving a
timeout when the half would run out on a scoring chance).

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
| Ranking | Orders every team | Win %, then average margin per game |
| Postseason | A list of stages, each choosing its games from what has been played | Conference championships, then the 12-team playoff |

A season steps through one stage per week of the regular season, then the
postseason stages. Games are simulated with the seed `<season seed>:<game id>`.

- The 127 real FCS opponents keep their names, but all play with one combined FCS
  rating fitted from the FBS-vs-FCS plays (`fcs` in the team file).
- Conference championship games are not in the schedule; they are played between whoever
  finishes first. Ten conferences have one (top two, or the Sun Belt's division winners).
- The playoff takes the five highest-ranked conference champions and the seven highest-ranked
  others, seeded by ranking. Seeds 5-12 play a first round on the higher seed's campus. The
  quarterfinals (Fiesta, Cotton, Peach, Rose) and semifinals (Orange, Sugar) follow the
  2026-27 sites; which seed plays in which quarterfinal bowl is a placeholder.
- Real scores are ignored: every game is simulated, though the ratings were fitted from the
  same season.

Not built: bowl games for everyone else, real tiebreaker lists, a schedule generator,
polls, and game and broadcast slotting.

## Season records

`node scripts/season.ts <year>` and the last line of `evaluate.py` check whether
win totals spread like real ones. Real records vary somewhat more than simulated
ones (surprise 1.23 in 2025 and 1.12 in 2026, where 1.0 is right), because every
game is simulated with the same fixed team strength.

All game-to-game variation comes from the plays, kicks and coaching decisions;
there is no per-game "form" modifier. After changing anything, run `evaluate.py`,
`npm run validate` and `npm run matrix`.

## Not modeled yet

In rough order of how much they are likely to matter:

1. The other penalties (delay of game, illegal formation, defensive holding).
2. Spikes and running out of bounds on purpose.
3. Blocked kicks, onside kicks, fakes.
4. Individual players: no QB/RB/WR names or injuries yet.
5. Weather, momentum, coaching personalities beyond fourth-down aggression.
6. Situational team skill the play ratings miss. In 2026 Utah went 12-0 against FBS teams where the model
   expected 8.1 wins: they converted 51% of third downs against an expected 42%, and opponents converted 33% of
   fourth downs against an expected 46%. First check whether such over-performance carries from early to late
   in a season; if it does, fit it as a rating.

## Known simplifications

- One season of data (2026). Ratings ignore previous seasons.
- Yardage does not change shape by down, distance or field position, apart from the goal line cutoff.
- Two-point and extra point rates are fixed values in `tuning.json`, not measured.
- A safety's free kick always gives the receiving team the ball at its own 40.
