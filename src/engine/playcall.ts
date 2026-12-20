/** Coaching decisions: what to call, when to hurry, when to sit on the ball. */
import { fourthDownShifts } from "./context.ts";
import { inFieldGoalRange, triesFieldGoal } from "./kicking.ts";
import { earlyKneelChance, lateFourthShifts, twoPointChance, USUAL_FLOOR, walkOffKickChance } from "./lategame.ts";
import { adjust, logit } from "./math.ts";
import { chance, random } from "./rng.ts";
import { margin, situationFor } from "./situation.ts";
import type { Config, GameState, Side } from "./types.ts";

export type Call = "rush" | "pass" | "punt" | "fieldGoal" | "kneel";

// Upper bounds; must match scripts/calibrate.py
const DISTANCE_BUCKETS = [1, 3, 6, 10, 99];
const FIELD_ZONES = [5, 20, 30, 37, 45, 55, 70, 100];
// the distances of context.json (scripts/context_fit.py), which the fitted kick effect is indexed by
const DISTANCES = [1, 3, 6, 10, 15, 99];

export function callPlay(game: GameState, config: Config): Call {
  if (canRunOutClock(game)) return "kneel";
  if (lastChanceKick(game, config)) return "fieldGoal";
  // NFL: a team that has the game won kneels before the arithmetic above says it must, as often as real teams did (any down)
  if (config.lateGame && game.quarter === 4 && chance(game.rng, earlyKneelChance(config.lateGame, margin(game), game.clock))) return "kneel";
  // NFL overtime: a team in range kicks early when the field goal would end the game
  if (config.lateGame && fieldGoalEndsGame(game) && chance(game.rng, walkOffKickChance(config.lateGame, game.down, game.yardsToGoal)) && inRange(game, config)) return "fieldGoal";
  if (game.down === 4) {
    const decision = fourthDown(game, config);
    if (decision !== "go") return decision;
  }
  // sitting on the ball at the end of the first half
  else if (game.quarter === 2 && game.clock <= 120 && chance(game.rng, situationFor(game, config).kneel)) return "kneel";
  return chance(game.rng, passProbability(game, config)) ? "pass" : "rush";
}

/** The winning team can kneel out the game: arithmetic on downs, seconds and timeouts. */
function canRunOutClock(game: GameState): boolean {
  if (game.quarter !== 4 || game.down === 4 || margin(game) <= 0) return false;
  const snaps = 4 - game.down;
  const stopped = Math.min(game.timeouts[game.possession === 0 ? 1 : 0], snaps);
  return game.clock <= 40 * (snaps - stopped) + 2 * stopped;
}

/**
 * Who calls timeout after a run or catch, if anyone. `seconds` is what would run
 * off without one.
 */
export function callTimeout(game: GameState, config: Config, seconds: number): Side | null {
  const offense = game.possession;
  const defense: Side = offense === 0 ? 1 : 0;
  const situation = situationFor(game, config);
  if (game.timeouts[offense] > 0) {
    // never let the half run out with points still to be had
    const needsIt =
      seconds >= game.clock &&
      ((game.quarter === 2 && inRange(game, config)) || (game.quarter === 4 && margin(game) <= 0 && margin(game) >= -8));
    if (needsIt || chance(game.rng, situation.offTimeout)) return offense;
  }
  if (game.timeouts[defense] > 0 && chance(game.rng, situation.defTimeout)) return defense;
  return null;
}

export function goForTwo(game: GameState, config: Config): boolean {
  if (config.lateGame) return chance(game.rng, twoPointChance(config.lateGame, margin(game), game.quarter, game.clock));
  if (game.quarter > 5 && game.rules.overtime.kind === "college") return true;
  if (game.quarter < 4) return false;
  const lead = margin(game);
  if (lead === -8) return chance(game.rng, 0.3);
  return [-10, -5, -2, 1, 5, 12].includes(lead);
}

function inRange(game: GameState, config: Config): boolean {
  return inFieldGoalRange(config, game.yardsToGoal, game.teams[game.possession].specialTeams);
}

/** NFL overtime, where a field goal ends the game: it puts the team ahead, and the first possession alone is not enough to end it. */
function fieldGoalEndsGame(game: GameState): boolean {
  const { overtime } = game.rules;
  if (game.quarter <= 4 || overtime.kind !== "nfl" || margin(game) > 0 || margin(game) <= -3) return false;
  return overtime.ending === "suddenDeath" || game.overtimePossessions >= 1;
}

/** Time is about to expire and three points are worth taking. */
function lastChanceKick(game: GameState, config: Config): boolean {
  if (!inRange(game, config)) return false;
  if (game.quarter === 2) return game.clock <= 8;
  const lead = margin(game);
  return (game.quarter === 4 || (game.quarter > 4 && game.rules.overtime.kind === "nfl")) && game.clock <= 8 && lead <= 0 && lead >= -3;
}

function fourthDown(game: GameState, config: Config): "go" | "punt" | "fieldGoal" {
  const { quarter, clock, distance, yardsToGoal } = game;
  const lead = margin(game);
  const kickable = inRange(game, config);

  // with the fitted late-game rules the lead and the time left only move the usual odds, below
  if (quarter >= 4 && !config.lateGame) {
    const late = quarter > 4 || clock <= 240;
    if (lead < -8 && clock <= 600) return "go";
    if (late && lead < -3) return "go";
    if (late && lead <= 0) {
      if (kickable && (lead > -3 || distance > 2)) return "fieldGoal";
      // trailing teams must go; a tied team outside field goal range punts, as real teams do (53 of 55 in 2021-26)
      if (lead < 0 && (quarter > 4 || clock <= 120)) return "go";
    }
  }

  const zone = FIELD_ZONES.findIndex((upper) => yardsToGoal <= upper);
  const bucket = DISTANCE_BUCKETS.findIndex((upper) => distance <= upper);
  const shifts = config.lateGame && quarter >= 4
    ? lateFourthShifts(config.lateGame, lead, quarter, clock, DISTANCES.findIndex((upper) => distance <= upper))
    : fourthDownShifts(config.context, lead, quarter, distance);
  const usual = config.lateGame && quarter >= 4 ? Math.max(config.league.goOnFourth[zone][bucket], USUAL_FLOOR) : config.league.goOnFourth[zone][bucket];
  const go = adjust(usual, shifts.go + config.league.scale.aggression * game.teams[game.possession].tendencies.aggression);
  if (random(game.rng) < go) return "go";
  // college overtime has no punts
  if (quarter > 4 && game.rules.overtime.kind === "college") return kickable ? "fieldGoal" : "go";
  const { specialTeams } = game.teams[game.possession];
  return triesFieldGoal(game.rng, config, yardsToGoal, specialTeams, shifts.kick) ? "fieldGoal" : "punt";
}

function passProbability(game: GameState, config: Config): number {
  const { league } = config;
  const bucket = DISTANCE_BUCKETS.findIndex((upper) => game.distance <= upper);
  const base = league.passByDownAndDistance[game.down - 1][bucket];
  // The team's own lean, relative to the league, applied on top of the situation.
  let shift = logit(game.teams[game.possession].tendencies.passRate) - logit(league.rates.pass);
  shift += situationFor(game, config).passShift;
  return adjust(base, shift);
}
