/** A game's events grouped into drives. */
import type { PlayEvent, Side } from "./types.ts";

export interface Drive {
  /** who had the ball; for a drive that is only a kickoff return, the returner */
  offense: Side;
  /** everything from the kickoff that began it through the try that may have ended it */
  events: PlayEvent[];
  /** the snaps (and penalties) among them: empty for a kickoff with no play after it */
  snaps: PlayEvent[];
}

/**
 * A drive begins with a kickoff, or else with the first snap after a change of
 * possession. Each overtime possession is its own drive.
 */
export function drives(events: PlayEvent[]): Drive[] {
  const list: Drive[] = [];
  for (const e of events) {
    const last = list[list.length - 1];
    if (e.type === "periodEnd" || e.type === "extraPoint" || e.type === "twoPoint") {
      last?.events.push(e);
    } else if (e.type === "kickoff") {
      list.push({ offense: e.offense, events: [e], snaps: [] });
    } else if (last && continues(last, e)) {
      last.events.push(e);
      last.snaps.push(e);
    } else {
      list.push({ offense: e.offense, events: [e], snaps: [e] });
    }
  }
  return list;
}

function continues(drive: Drive, snap: PlayEvent): boolean {
  if (drive.offense !== snap.offense) return false;
  const first = drive.snaps[0] ?? drive.events[0];
  return Math.max(first.quarter - 4, 0) === Math.max(snap.quarter - 4, 0);
}

/** Runs, passes, sacks and kneels. */
export function offensivePlays(drive: Drive): PlayEvent[] {
  return drive.snaps.filter((e) => e.type === "rush" || e.type === "pass" || e.type === "sack" || e.type === "kneel");
}

/** How far the drive moved the ball, penalties included. */
export function driveYards(drive: Drive): number {
  let yards = 0;
  for (const e of offensivePlays(drive)) if (e.result !== "interception") yards += e.yards;
  for (const e of drive.snaps) {
    if (e.type === "penalty") yards += e.yards;
    else if (e.penalty) yards += e.penalty.on === drive.offense ? -e.penalty.yards : e.penalty.yards;
  }
  return yards;
}
