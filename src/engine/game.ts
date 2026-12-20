/**
 * The play-by-play state machine. Call createGame() once, then stepGame() until
 * game.phase is "final" (or use simulateGame() to do it all).
 */
import { KNEEL_SECONDS, liveSeconds, stoppageSeconds } from "./clock.ts";
import * as kicking from "./kicking.ts";
import { matchup } from "./matchup.ts";
import { contextShifts } from "./context.ts";
import { drawFoulAfterPlay, drawPenalty, type Flag } from "./penalties.ts";
import { clamp, quantile } from "./math.ts";
import { passPlay, runPlay } from "./outcomes.ts";
import { onsideKick, onsideOutcome } from "./lategame.ts";
import { callPlay, callTimeout, goForTwo } from "./playcall.ts";
import { chance, createRng, random } from "./rng.ts";
import { margin } from "./situation.ts";
import { COLLEGE_RULES, SKILLS, type Config, type GameStart, type GameState, type PlayEvent, type PlayResult, type PlayType, type Rules, type Side, type Team } from "./types.ts";

export interface GameOptions {
  seed?: number | string;
  neutralSite?: boolean;
  /** begin mid-game (see GameStart) instead of with the opening kickoff */
  start?: GameStart;
  /** a playoff game: the config's playoff rules apply (the NFL plays on in overtime instead of tying) */
  playoff?: boolean;
  /** the rules to play by; simulateGame takes them from the config when this is left out */
  rules?: Rules;
}

/** The rules of a game under this config. */
export const rulesFor = (config: Config, playoff = false): Rules =>
  config.rules ? (playoff ? config.rules.playoff : config.rules.regular) : COLLEGE_RULES;

const QUARTER_SECONDS = 900;
const OVERTIME_SPOT = 25;

const other = (side: Side): Side => (side === 0 ? 1 : 0);

export function createGame(home: Team, away: Team, options: GameOptions = {}): GameState {
  const rng = createRng(options.seed ?? 1);
  const openingReceiver: Side = chance(rng, 0.5) ? 0 : 1;
  const state: GameState = {
    teams: [home, away],
    neutralSite: options.neutralSite ?? false,
    rng,
    phase: "kickoff",
    quarter: 1,
    clock: QUARTER_SECONDS,
    score: [0, 0],
    possession: openingReceiver,
    openingReceiver,
    timeouts: [3, 3],
    down: 1,
    distance: 10,
    yardsToGoal: 65,
    overtimePossessions: 0,
    rules: options.rules ?? COLLEGE_RULES,
  };
  return options.start ? begin(state, options.start) : state;
}

/** Moves a new game to the given point: the quarter, clock and score, and either a kickoff or the ball in play. */
function begin(game: GameState, start: GameStart): GameState {
  game.quarter = start.quarter ?? game.quarter;
  game.clock = start.clock ?? QUARTER_SECONDS;
  game.score = start.score ? [start.score[0], start.score[1]] : game.score;
  game.timeouts = start.timeouts ? [start.timeouts[0], start.timeouts[1]] : game.timeouts;
  game.openingReceiver = start.openingReceiver ?? game.openingReceiver;
  if (start.ball) {
    const { offense, down, distance, yardsToGoal } = start.ball;
    game.phase = "scrimmage";
    game.possession = offense;
    Object.assign(game, { down, distance, yardsToGoal });
  } else if (start.kickoff !== undefined) {
    kickTo(game, start.kickoff);
  }
  return game;
}

export function simulateGame(home: Team, away: Team, config: Config, options: GameOptions = {}) {
  const game = createGame(home, away, { ...options, rules: options.rules ?? rulesFor(config, options.playoff) });
  const events: PlayEvent[] = [];
  while (game.phase !== "final") events.push(...stepGame(game, config));
  return { game, events };
}

/** Advance by one play. Mutates `game` and returns what happened. */
export function stepGame(game: GameState, config: Config): PlayEvent[] {
  if (game.phase === "final") return [];

  const event =
    game.phase === "kickoff" ? kickoffPlay(game, config)
    : game.phase === "try" ? tryPlay(game, config)
    : scrimmagePlay(game, config);
  event.score = [game.score[0], game.score[1]];

  const events = [event];
  endExpiredQuarter(game, events);
  return events;
}

/** A blank event describing the situation at the snap. */
function snapshot(game: GameState, type: PlayType, result: PlayResult): PlayEvent {
  const scrimmage = game.phase === "scrimmage" && type !== "periodEnd";
  return {
    type,
    result,
    offense: game.possession,
    quarter: game.quarter,
    clock: game.clock,
    down: scrimmage ? game.down : 0,
    distance: scrimmage ? game.distance : 0,
    yardsToGoal: game.yardsToGoal,
    yards: 0,
    seconds: 0,
    firstDown: false,
    touchdown: null,
    safety: false,
    turnoverOnDowns: false,
    penalty: null,
    timeout: null,
    timeouts: [game.timeouts[0], game.timeouts[1]],
    score: [game.score[0], game.score[1]],
  };
}

const isCollegeOvertime = (game: GameState) => game.quarter > 4 && game.rules.overtime.kind === "college";

function useClock(game: GameState, event: PlayEvent, seconds: number): void {
  if (isCollegeOvertime(game)) return;
  event.seconds = Math.min(seconds, game.clock);
  game.clock -= event.seconds;
}

function kickoffPlay(game: GameState, config: Config): PlayEvent {
  const event = snapshot(game, "kickoff", "return");
  const late = config.lateGame;
  // a trailing team late in the fourth quarter may kick onside (the receiving team's lead is the kicker's deficit)
  if (late && onsideKick(late, game.rng, margin(game), game.quarter, game.clock)) {
    const outcome = onsideOutcome(late, game.rng);
    useClock(game, event, stoppageSeconds(game, config, "kickoff"));
    event.onside = outcome.recovered ? "recovered" : "failed";
    event.yards = 100 - outcome.yardsToGoal;
    startDrive(game, outcome.recovered ? other(game.possession) : game.possession, outcome.yardsToGoal);
    return event;
  }
  const kick = kicking.kickoff(game.rng, config);
  useClock(game, event, stoppageSeconds(game, config, "kickoff"));
  if (kick.touchdown) {
    scoreTouchdown(game, event, game.possession);
  } else {
    startDrive(game, game.possession, kick.yardsToGoal);
    event.yards = 100 - kick.yardsToGoal;
  }
  return event;
}

function tryPlay(game: GameState, config: Config): PlayEvent {
  const side = game.possession;
  let event: PlayEvent;
  if (goForTwo(game, config)) {
    const good = chance(game.rng, config.tuning.twoPoint);
    event = snapshot(game, "twoPoint", good ? "good" : "noGood");
    if (good) game.score[side] += 2;
  } else {
    const good = kicking.extraPointIsGood(game.rng, config, game.teams[side].specialTeams.kicking);
    event = snapshot(game, "extraPoint", good ? "good" : "noGood");
    if (good) game.score[side] += 1;
  }
  if (isCollegeOvertime(game)) endOvertimePossession(game);
  else if (!overtimeDecided(game)) kickTo(game, other(side));
  return event;
}

function scrimmagePlay(game: GameState, config: Config): PlayEvent {
  const call = callPlay(game, config);
  const flag = call === "kneel" ? null : drawPenalty(game, config, call);
  if (flag) return penaltyPlay(game, config, flag);
  if (call === "punt") return puntPlay(game, config);
  if (call === "fieldGoal") return fieldGoalPlay(game, config);
  if (call === "kneel") return applyGain(game, config, snapshot(game, "kneel", "gain"), -1);

  const shift = matchup(game, game.possession, config.league);
  const situation = contextShifts(config.context, game.down, game.distance, game.yardsToGoal);
  for (const skill of SKILLS) shift[skill] += situation[skill];
  const outcome = call === "pass" ? passPlay(game.rng, config.league, shift) : runPlay(game.rng, config.league, shift);
  const event = snapshot(game, outcome.type, outcome.result);

  if (outcome.result === "interception") return turnover(game, config, event, 0);
  if (outcome.result === "fumble") {
    // a ball carrier who already crossed the goal line cannot lose it
    if (outcome.yards < game.yardsToGoal) return turnover(game, config, event, outcome.yards);
    event.result = outcome.type === "pass" ? "complete" : "gain";
  }
  return applyGain(game, config, event, outcome.yards);
}

/** A play with no turnover: move the ball, then update score or down and distance. */
function applyGain(game: GameState, config: Config, event: PlayEvent, rawYards: number): PlayEvent {
  const offense = game.possession;
  const incomplete = event.result === "incomplete";
  const yards = Math.min(rawYards, game.yardsToGoal);
  const spot = game.yardsToGoal - yards;
  event.yards = yards;

  if (spot <= 0) {
    useClock(game, event, stoppageSeconds(game, config, "score"));
    scoreTouchdown(game, event, offense);
    return event;
  }
  if (spot >= 100) {
    useClock(game, event, stoppageSeconds(game, config, "score"));
    event.yards = game.yardsToGoal - 100;
    event.safety = true;
    game.score[other(offense)] += 2;
    if (isCollegeOvertime(game) || overtimeDecided(game)) game.phase = "final";
    else startDrive(game, other(offense), 60); // free kick from the team that was tackled
    return event;
  }

  const converted = !incomplete && yards >= game.distance;
  let foul = event.type === "kneel" ? null : drawFoulAfterPlay(game, config, spot);
  // a foul by the offense changes nothing once the ball has gone over on downs
  if (foul && !foul.onDefense && !converted && game.down === 4) foul = null;
  if (foul) event.penalty = { name: foul.name, on: foul.onDefense ? other(offense) : offense, yards: foul.yards };

  event.firstDown = converted || (foul?.onDefense ?? false);
  const lostOnDowns = !event.firstDown && game.down === 4;
  if (foul) {
    const seconds = stoppageSeconds(game, config, "penalty");
    useClock(game, event, foul.onDefense ? Math.min(seconds, game.clock - 1) : seconds);
  } else if (incomplete) useClock(game, event, stoppageSeconds(game, config, "incompletion"));
  else if (lostOnDowns) useClock(game, event, stoppageSeconds(game, config, "turnover"));
  else runningClock(game, config, event);
  game.yardsToGoal = foul?.onDefense ? spot - foul.yards : spot;

  if (event.firstDown) {
    game.down = 1;
    game.distance = Math.min(10, game.yardsToGoal);
  } else if (lostOnDowns) {
    event.turnoverOnDowns = true;
    changePossession(game, 100 - spot);
  } else {
    game.down += 1;
    game.distance -= yards;
  }
  if (foul && !foul.onDefense) {
    game.yardsToGoal += foul.yards;
    game.distance += foul.yards;
  }
  return event;
}

/** The ball stays in play: either a timeout stops the clock or it runs until the next snap. */
function runningClock(game: GameState, config: Config, event: PlayEvent): void {
  if (isCollegeOvertime(game)) return;
  const defense = other(game.possession);
  let seconds: number;
  let timeout: Side | null;
  if (event.type === "kneel") {
    // a trailing defense stops the clock after a knee
    seconds = KNEEL_SECONDS;
    timeout = game.quarter === 4 && game.timeouts[defense] > 0 ? defense : null;
  } else {
    seconds = liveSeconds(game, config, event.type === "pass", event.firstDown);
    timeout = callTimeout(game, config, seconds);
  }
  if (timeout !== null) {
    seconds = event.type === "kneel" ? 2 : stoppageSeconds(game, config, "timeout");
    // none is called when the play itself runs out the half
    if (seconds < game.clock) {
      game.timeouts[timeout] -= 1;
      event.timeout = timeout;
      event.timeouts = [game.timeouts[0], game.timeouts[1]];
    }
  }
  useClock(game, event, seconds);
}

/** Mark off the yards and replay the down, unless the penalty moves the chains. */
function penaltyPlay(game: GameState, config: Config, flag: Flag): PlayEvent {
  const event = snapshot(game, "penalty", "accepted");
  event.penalty = { name: flag.name, on: flag.onDefense ? other(game.possession) : game.possession, yards: flag.yards };
  event.yards = flag.onDefense ? flag.yards : -flag.yards;

  const seconds = stoppageSeconds(game, config, "penalty");
  // a half cannot end on a defensive penalty
  useClock(game, event, flag.onDefense ? Math.min(seconds, game.clock - 1) : seconds);

  game.yardsToGoal -= event.yards;
  const automatic = flag.name === "defensiveInterference" || flag.name === "defensivePersonalFoul";
  event.firstDown = flag.onDefense && (automatic || flag.yards >= game.distance);
  if (event.firstDown) {
    game.down = 1;
    game.distance = Math.min(10, game.yardsToGoal);
  } else {
    game.distance -= event.yards;
  }
  return event;
}

function turnover(game: GameState, config: Config, event: PlayEvent, yards: number): PlayEvent {
  const { rates, yards: tables } = config.league;
  const interception = event.result === "interception";
  event.yards = yards;
  useClock(game, event, stoppageSeconds(game, config, "turnover"));

  if (chance(game.rng, interception ? rates.pickSix : rates.fumbleTouchdown)) {
    scoreTouchdown(game, event, other(game.possession));
    return event;
  }
  const deadSpot = game.yardsToGoal - yards;
  const shift = interception ? Math.round(quantile(tables.turnoverShift, random(game.rng))) : 0;
  const spot = 100 - deadSpot + shift;
  changePossession(game, spot >= 100 ? 80 : clamp(spot, 1, 99));
  return event;
}

function puntPlay(game: GameState, config: Config): PlayEvent {
  const event = snapshot(game, "punt", "return");
  const kick = kicking.punt(game.rng, config, game.yardsToGoal, game.teams[game.possession].specialTeams.punting);
  // a return for a score has no net: the model does not split the kick from the return
  event.yards = kick.touchdown ? 0 : kick.net;
  useClock(game, event, stoppageSeconds(game, config, "punt"));
  if (kick.touchdown) scoreTouchdown(game, event, other(game.possession));
  else {
    if (kick.touchback) event.result = "touchback";
    changePossession(game, kick.yardsToGoal);
  }
  return event;
}

function fieldGoalPlay(game: GameState, config: Config): PlayEvent {
  const side = game.possession;
  const good = kicking.fieldGoalIsGood(game.rng, config, game.yardsToGoal, game.teams[side].specialTeams);
  const event = snapshot(game, "fieldGoal", good ? "good" : "noGood");
  event.yards = kicking.fieldGoalDistance(game.yardsToGoal);
  useClock(game, event, stoppageSeconds(game, config, "fieldGoal"));

  if (good) game.score[side] += 3;
  if (isCollegeOvertime(game)) endOvertimePossession(game);
  else if (good) {
    if (!overtimeDecided(game)) kickTo(game, other(side));
  }
  // a miss hands the ball over at the spot of the kick, but never inside the 20
  else changePossession(game, Math.min(100 - (game.yardsToGoal + 7), 80));
  return event;
}

function scoreTouchdown(game: GameState, event: PlayEvent, side: Side): void {
  event.touchdown = side;
  game.score[side] += 6;
  // a defensive touchdown in overtime ends the game on the spot
  if (game.quarter > 4 && side !== game.possession) {
    game.phase = "final";
    return;
  }
  game.possession = side;
  game.phase = "try";
  game.yardsToGoal = game.rules.tryFrom;

  // skip the try when it cannot change the winner
  const expired = game.quarter === 4 && game.clock === 0 && (margin(game) > 0 || margin(game) < -2);
  const walkOff = isCollegeOvertime(game)
    ? game.overtimePossessions === 1 && margin(game) > 0
    : game.quarter > 4 && margin(game) > 2 && decides(game, game.overtimePossessions + 1);
  if (walkOff) game.phase = "final";
  else if (expired) kickTo(game, other(side));
}

function startDrive(game: GameState, side: Side, yardsToGoal: number): void {
  game.phase = "scrimmage";
  game.possession = side;
  game.yardsToGoal = yardsToGoal;
  game.down = 1;
  game.distance = Math.min(10, yardsToGoal);
}

function kickTo(game: GameState, receiver: Side): void {
  game.phase = "kickoff";
  game.possession = receiver;
  game.yardsToGoal = 65;
}

/** The other team takes over at `yardsToGoal` (from its own point of view). */
function changePossession(game: GameState, yardsToGoal: number): void {
  if (isCollegeOvertime(game)) endOvertimePossession(game);
  else if (!overtimeDecided(game)) startDrive(game, other(game.possession), yardsToGoal);
}

/** NFL overtime: whether the score settles the game once this many possessions have ended. */
function decides(game: GameState, possessions: number): boolean {
  const { overtime } = game.rules;
  const lead = Math.abs(game.score[0] - game.score[1]);
  if (overtime.kind !== "nfl" || lead === 0) return false;
  // after both teams have had the ball it is sudden death; the first possession alone ends it only as the ending says
  if (overtime.ending === "suddenDeath" || possessions >= 2) return true;
  return overtime.ending === "modified" && lead >= 6; // a touchdown on the first possession
}

/** A possession has ended in NFL overtime (never in the other periods): count it, and finish the game if the score decides it. */
function overtimeDecided(game: GameState): boolean {
  if (game.quarter <= 4 || game.rules.overtime.kind !== "nfl") return false;
  game.overtimePossessions += 1;
  if (!decides(game, game.overtimePossessions)) return false;
  game.phase = "final";
  return true;
}

/**
 * College overtime: each team gets a possession from the 25 per period. From the
 * third period on, a "possession" is a single two-point attempt.
 */
function endOvertimePossession(game: GameState): void {
  game.overtimePossessions += 1;
  if (game.overtimePossessions === 1) {
    startOvertimePossession(game, other(game.possession));
    return;
  }
  if (game.score[0] !== game.score[1]) {
    game.phase = "final";
    return;
  }
  // next period: whoever went second now goes first
  game.quarter += 1;
  game.overtimePossessions = 0;
  startOvertimePossession(game, game.possession);
}

function startOvertimePossession(game: GameState, side: Side): void {
  startDrive(game, side, OVERTIME_SPOT);
  if (game.quarter >= 7) {
    game.phase = "try";
    game.yardsToGoal = game.rules.tryFrom;
  }
}

/** Overtime in the NFL: a timed period opened by a kickoff to the team that won the toss. */
function startTimedOvertime(game: GameState, rules: Extract<Rules["overtime"], { kind: "nfl" }>): void {
  game.clock = rules.minutes * 60;
  game.timeouts = [rules.timeouts, rules.timeouts];
  game.overtimePossessions = game.quarter === 5 ? 0 : game.overtimePossessions;
  kickTo(game, chance(game.rng, 0.5) ? 0 : 1);
}

function endExpiredQuarter(game: GameState, events: PlayEvent[]): void {
  // a try after a touchdown is still played with no time on the clock
  if (isCollegeOvertime(game) || game.clock > 0 || game.phase === "try" || game.phase === "final") return;

  events.push(snapshot(game, "periodEnd", "gain"));
  const { overtime, ties } = game.rules;
  if (game.quarter === 4 || game.quarter > 4) {
    if (game.score[0] !== game.score[1] || (game.quarter > 4 && ties)) {
      game.phase = "final";
      return;
    }
    game.quarter += 1;
    if (overtime.kind === "nfl") startTimedOvertime(game, overtime);
    else startOvertimePossession(game, chance(game.rng, 0.5) ? 0 : 1);
    return;
  }
  game.quarter += 1;
  game.clock = QUARTER_SECONDS;
  if (game.quarter === 3) {
    game.timeouts = [3, 3];
    kickTo(game, other(game.openingReceiver));
  }
}
