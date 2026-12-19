/** Where each play of a drive chart starts and ends on the field. No DOM, so it can be tested. */
import type { PlayEvent, Side } from "../engine/types.ts";

export const KICKOFF_SPOT = 35; // kickoffs are from the kicking team's 35

/**
 * The field runs from the home team's goal line (0) to the away team's (100). A team's yards to goal turn into a place on it:
 * the home team drives toward 100, the away team toward 0.
 */
export const place = (side: Side, yardsToGoal: number): number => (side === 0 ? 100 - yardsToGoal : yardsToGoal);
const goalOf = (side: Side): number => (side === 0 ? 100 : 0);

/** The play that follows `e`, skipping the end of a period and the try after a touchdown. */
export function following(events: PlayEvent[], index: number): PlayEvent | undefined {
  return events.slice(index + 1).find((e) => e.type !== "periodEnd" && e.type !== "extraPoint" && e.type !== "twoPoint");
}

/**
 * From where the ball was snapped to where the next play begins, so every yard is on the chart: the gain, the return after a
 * kick or a turnover, a penalty. A score ends at the goal line it was scored on. The last play of a game has no next play,
 * and is drawn as the yards it gained.
 */
export function span(e: PlayEvent, next: PlayEvent | undefined): { from: number; to: number } {
  const from = e.type === "kickoff" ? place(e.offense, KICKOFF_SPOT) : place(e.offense, e.yardsToGoal);
  if (e.touchdown !== null) return { from, to: goalOf(e.touchdown) };
  if (e.type === "fieldGoal") return { from, to: goalOf(e.offense) };
  // overtime puts the ball on the 25 whatever the last spot was, so a play before it is only its own gain
  const reset = next !== undefined && next.quarter > 4 && next.quarter !== e.quarter;
  if (next && next.type !== "kickoff" && !reset) return { from, to: place(next.offense, next.yardsToGoal) };
  if (e.result === "incomplete" || e.result === "interception") return { from, to: from };
  const gained = place(e.offense, e.yardsToGoal) + (e.offense === 0 ? e.yards : -e.yards);
  return { from, to: Math.max(0, Math.min(100, gained)) };
}

/**
 * The line of scrimmage and the line to gain for the play about to be snapped, or none when it is a kickoff or a try.
 * The line to gain stops at the goal line when there is less than the distance left.
 */
export function downLines(next: PlayEvent | undefined): { scrimmage: number; toGain: number } | undefined {
  if (!next || next.down < 1 || next.type === "kickoff") return undefined;
  const scrimmage = place(next.offense, next.yardsToGoal);
  const toGain = next.offense === 0 ? scrimmage + next.distance : scrimmage - next.distance;
  return { scrimmage, toGain: Math.max(0, Math.min(100, toGain)) };
}
