/** Words for a drive's summary line. */
import type { Drive } from "../engine/drives.ts";
import { driveYards, offensivePlays } from "../engine/drives.ts";
import type { PlayEvent } from "../engine/types.ts";
import { formatClock, periodName } from "./describe.ts";

/** How the drive ended. */
export function driveResult(drive: Drive): string {
  const end = drive.events.filter((e) => e.type !== "periodEnd" && e.type !== "extraPoint" && e.type !== "twoPoint").pop()!;
  if (end.touchdown !== null) {
    if (end.type === "kickoff") return "Kickoff return TD";
    if (end.touchdown === drive.offense) return "Touchdown";
    const how = end.type === "punt" ? "Punt" : end.result === "interception" ? "Interception" : "Fumble";
    return `${how} returned for TD`;
  }
  if (end.safety) return "Safety";
  if (end.type === "punt") return "Punt";
  if (end.type === "fieldGoal") return end.result === "good" ? "Field goal" : "Missed field goal";
  if (end.result === "interception") return "Interception";
  if (end.result === "fumble") return "Fumble";
  if (end.turnoverOnDowns) return "Turnover on downs";
  return end.quarter === 2 ? "End of half" : "End of game";
}

/** e.g. "Q2 4:27 · from own 20 · 8 plays, 75 yards · 3:12" */
export function driveDetail(drive: Drive): string {
  const first = drive.events[0];
  const when = `${periodName(first.quarter)}${first.clock === 0 && first.quarter > 4 ? "" : ` ${formatClock(first.clock)}`}`;
  const snap: PlayEvent | undefined = drive.snaps[0];
  if (!snap) return when;
  const from = snap.yardsToGoal > 50 ? `own ${100 - snap.yardsToGoal}` : snap.yardsToGoal === 50 ? "50" : `opp ${snap.yardsToGoal}`;
  const plays = offensivePlays(drive).length;
  const yards = driveYards(drive);
  const seconds = drive.snaps.reduce((sum, e) => sum + e.seconds, 0);
  return [
    when,
    `from ${from}`,
    `${plays} ${plays === 1 ? "play" : "plays"}, ${yards} ${Math.abs(yards) === 1 ? "yard" : "yards"}`,
    formatClock(seconds),
  ].join(" · ");
}

/** Did either side put points up during it? */
export function isScoring(drive: Drive, before: [number, number]): boolean {
  const after = drive.events[drive.events.length - 1].score;
  return after[0] !== before[0] || after[1] !== before[1];
}
