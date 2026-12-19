/** Kickoffs, punts, field goals and extra points. */
import { adjust, clamp, quantile } from "./math.ts";
import { chance, random, type Rng } from "./rng.ts";
import type { Config, Team } from "./types.ts";

/** Where the receiving team starts (yards to goal), or a return touchdown. */
export function kickoff(rng: Rng, config: Config): { touchdown: boolean; yardsToGoal: number } {
  const { league } = config;
  if (chance(rng, league.rates.kickoffReturnTouchdown)) return { touchdown: true, yardsToGoal: 0 };
  const start = Math.round(quantile(league.yards.kickoffStart, random(rng)));
  return { touchdown: false, yardsToGoal: clamp(start, 1, 99) };
}

/** `yardsToGoal` in the result is from the receiving team's point of view. */
export function punt(rng: Rng, config: Config, yardsToGoal: number, punting: number) {
  const { league } = config;
  const net = Math.round(quantile(league.yards.puntNet, random(rng)) + league.scale.punting * punting);
  if (chance(rng, league.rates.puntReturnTouchdown)) return { touchdown: true, touchback: false, net, yardsToGoal: 0 };
  if (net >= yardsToGoal) return { touchdown: false, touchback: true, net: yardsToGoal, yardsToGoal: 80 };
  return { touchdown: false, touchback: false, net, yardsToGoal: clamp(100 - (yardsToGoal - net), 1, 99) };
}

/** Length of a field goal tried from this spot: add the end zone and the snap. */
export function fieldGoalDistance(yardsToGoal: number): number {
  return yardsToGoal + 17;
}

/** The distance as this team's kicker feels it: a longer range makes every kick play shorter. */
function feltDistance(config: Config, yardsToGoal: number, specialTeams: Team["specialTeams"]): number {
  return fieldGoalDistance(yardsToGoal) - config.league.scale.range * specialTeams.range;
}

/** A league curve of log-odds against distance. */
function byDistance([intercept, perYard]: [number, number], distance: number): number {
  return 1 / (1 + Math.exp(-(intercept + perYard * distance)));
}

export function inFieldGoalRange(config: Config, yardsToGoal: number, specialTeams: Team["specialTeams"]): boolean {
  return feltDistance(config, yardsToGoal, specialTeams) <= config.league.kicking.longest;
}

/** On a fourth down the team will not go for: does it kick rather than punt? */
export function triesFieldGoal(rng: Rng, config: Config, yardsToGoal: number, specialTeams: Team["specialTeams"], shift = 0): boolean {
  const distance = feltDistance(config, yardsToGoal, specialTeams);
  return distance <= config.league.kicking.longest && chance(rng, adjust(byDistance(config.league.kicking.attempt, distance), shift));
}

export function fieldGoalIsGood(rng: Rng, config: Config, yardsToGoal: number, specialTeams: Team["specialTeams"]): boolean {
  const base = byDistance(config.league.kicking.make, feltDistance(config, yardsToGoal, specialTeams));
  return chance(rng, adjust(base, config.league.scale.kicking * specialTeams.kicking));
}

export function extraPointIsGood(rng: Rng, config: Config, kicking: number): boolean {
  return chance(rng, adjust(config.league.rates.extraPoint, config.league.scale.kicking * kicking));
}
