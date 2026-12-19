/** Which plays deserve a beat before the next one, for any live feed. */
import type { PlayEvent } from "../engine/types.ts";

/** True if event `index` put points on the board, handed the ball to the other team, or ended the first half. */
export function deservesPause(events: PlayEvent[], index: number): boolean {
  const event = events[index];
  if (event.type === "periodEnd") return event.quarter === 2;
  const before = events[index - 1]?.score ?? [0, 0];
  if (event.score[0] !== before[0] || event.score[1] !== before[1]) return true;
  const next = events.slice(index + 1).find((e) => e.type !== "periodEnd");
  return next !== undefined && next.offense !== event.offense;
}
