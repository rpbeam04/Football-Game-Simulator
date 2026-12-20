/**
 * The NFL's late-game decisions as fitted to real games (scripts/lategame_fit.py, data/nfl/lategame.json): fourth downs in the
 * fourth quarter and overtime, going for two, and onside kicks. Pure readers of the fitted tables; playcall.ts and game.ts
 * decide where to use them. Without the table the hand-written college rules apply.
 */
import { quantile } from "./math.ts";
import { chance, random, type Rng } from "./rng.ts";
import type { LateGame } from "./types.ts";

/** The usual chance of going for it is never taken below this when a fitted shift is added: the shifts were fitted from it (lategame_fit.py). */
export const USUAL_FLOOR = 0.005;

const bucket = (value: number, bounds: number[]) => {
  const at = bounds.findIndex((upper) => value <= upper);
  return at < 0 ? bounds.length - 1 : at;
};

/** Log-odds to add to the usual chance of going for it and of kicking (rather than punting) on a late fourth down. */
export function lateFourthShifts(late: LateGame, lead: number, quarter: number, clock: number, distanceBucket: number): { go: number; kick: number } {
  const { fourth } = late;
  const row = quarter > 4 ? fourth.times.length : bucket(clock, fourth.times);
  const column = bucket(lead, fourth.leads);
  return { go: fourth.go.cells[row][column], kick: fourth.kick.level + fourth.kick.distance[distanceBucket] + fourth.kick.cells[row][column] };
}

/** The chance of going for two after a touchdown, given the offense's lead once the touchdown is counted. */
export function twoPointChance(late: LateGame, lead: number, quarter: number, clock: number): number {
  const rates = late.twoPoint.rates;
  const phase = quarter < 4 ? 0 : quarter === 4 && clock > 300 ? 1 : 2;
  const at = Math.max(0, Math.min(rates[phase].length - 1, lead - late.twoPoint.minLead));
  return rates[phase][at];
}

/** The chance a team that is ahead kneels early (out-of-reach games), beyond what the clock arithmetic asks for. */
export function earlyKneelChance(late: LateGame, lead: number, clock: number): number {
  const { times, leads, rate } = late.kneel;
  if (lead < 1 || clock > times[times.length - 1]) return 0;
  return rate[bucket(clock, times)][bucket(lead, leads)];
}

/** The chance of kicking on an early down in overtime, given that a made field goal would end the game. */
export function walkOffKickChance(late: LateGame, down: number, yardsToGoal: number): number {
  const { yards, rate } = late.walkOff;
  return yardsToGoal > yards[yards.length - 1] || down > 3 ? 0 : rate[down - 1][bucket(yardsToGoal, yards)];
}

/**
 * Whether the team that scored is kicked an onside kick to: only in the fourth quarter, when the kicking team trails.
 * `lead` is the receiving team's lead, which is the kicking team's deficit.
 */
export function onsideKick(late: LateGame, rng: Rng, lead: number, quarter: number, clock: number): boolean {
  const { onside } = late;
  if (quarter !== 4 || lead < 1 || clock > onside.times[onside.times.length - 1]) return false;
  return chance(rng, onside.attempt[bucket(clock, onside.times)][bucket(lead, onside.deficits)]);
}

/** How an onside kick ends: whether the kicking team recovered it, and where the team with the ball starts (its yards to goal). */
export function onsideOutcome(late: LateGame, rng: Rng): { recovered: boolean; yardsToGoal: number } {
  const recovered = chance(rng, late.onside.recover);
  const table = recovered ? late.onside.startRecovered : late.onside.startFailed;
  return { recovered, yardsToGoal: Math.min(99, Math.max(1, Math.round(quantile(table, random(rng))))) };
}
