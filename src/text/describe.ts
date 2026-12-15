/** Turns engine events into readable lines. Shared by any front end. */
import type { PlayEvent, Team } from "../engine/types.ts";

const PENALTY_NAMES = {
  falseStart: "false start",
  offside: "offside",
  holding: "holding",
  defensiveInterference: "pass interference",
  offensiveInterference: "offensive pass interference",
  defensivePersonalFoul: "personal foul",
  offensivePersonalFoul: "personal foul",
};

export function formatClock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function periodName(quarter: number): string {
  if (quarter <= 4) return `Q${quarter}`;
  return quarter === 5 ? "OT" : `${quarter - 4}OT`;
}

/** e.g. "3rd & 4 at ABC 35" */
export function situation(e: PlayEvent, teams: [Team, Team]): string {
  if (e.down === 0) return "";
  const suffix = ["st", "nd", "rd", "th"][e.down - 1];
  const distance = e.distance >= e.yardsToGoal ? "Goal" : String(e.distance);
  const own = teams[e.offense].abbr;
  const theirs = teams[e.offense === 0 ? 1 : 0].abbr;
  const spot =
    e.yardsToGoal === 50 ? "50" : e.yardsToGoal > 50 ? `${own} ${100 - e.yardsToGoal}` : `${theirs} ${e.yardsToGoal}`;
  return `${e.down}${suffix} & ${distance} at ${spot}`;
}

export function describePlay(e: PlayEvent, teams: [Team, Team]): string {
  const timeout = e.timeout === null ? "" : ` Timeout ${teams[e.timeout].name}.`;
  const foul =
    e.penalty && e.type !== "penalty"
      ? ` PENALTY: personal foul on ${teams[e.penalty.on].name}, ${e.penalty.yards} yards.`
      : "";
  return describeAction(e, teams) + foul + timeout;
}

function describeAction(e: PlayEvent, teams: [Team, Team]): string {
  const offense = teams[e.offense].name;
  const defense = teams[e.offense === 0 ? 1 : 0].name;
  const gain = e.yards === 0 ? "no gain" : e.yards > 0 ? `${e.yards} yards` : `a loss of ${-e.yards}`;
  const scored = e.touchdown === null ? "" : ` TOUCHDOWN ${teams[e.touchdown].name}!`;
  const extra =
    (e.safety ? " SAFETY!" : "") +
    (e.turnoverOnDowns ? " Turnover on downs." : "") +
    (e.firstDown && e.touchdown === null ? " First down." : "");
  const fumbled = `FUMBLE recovered by ${defense}.${scored}`;

  switch (e.type) {
    case "rush":
      if (e.result === "fumble") return `${offense} rush for ${gain}, ${fumbled}`;
      return `${offense} rush for ${gain}.${scored}${extra}`;
    case "pass":
      if (e.result === "interception") return `${offense} pass INTERCEPTED by ${defense}.${scored}`;
      if (e.result === "incomplete") return `${offense} pass incomplete.${extra}`;
      if (e.result === "fumble") return `${offense} pass complete for ${gain}, ${fumbled}`;
      return `${offense} pass complete for ${gain}.${scored}${extra}`;
    case "sack":
      if (e.result === "fumble") return `${offense} QB sacked, ${fumbled}`;
      return `${offense} QB sacked for ${gain}.${extra}`;
    case "kneel":
      return `${offense} take a knee.`;
    case "punt":
      if (e.result === "touchback") return `${offense} punt, touchback.`;
      if (e.touchdown !== null) return `${offense} punt, returned by ${defense}.${scored}`;
      return `${offense} punt, net ${e.yards} yards.`;
    case "fieldGoal":
      return `${offense} ${e.yards}-yard field goal is ${e.result === "good" ? "GOOD" : "NO GOOD"}.`;
    case "kickoff":
      if (e.touchdown !== null) return `Kickoff returned by ${offense}.${scored}`;
      return `Kickoff to ${offense}, start at own ${e.yards}.`;
    case "extraPoint":
      return `${offense} extra point is ${e.result === "good" ? "good" : "no good"}.`;
    case "twoPoint":
      return `${offense} two-point try ${e.result === "good" ? "is GOOD" : "fails"}.`;
    case "penalty": {
      const against = teams[e.penalty!.on].name;
      const chains = e.firstDown ? " First down." : "";
      return `PENALTY: ${PENALTY_NAMES[e.penalty!.name]} on ${against}, ${e.penalty!.yards} yards.${chains}`;
    }
    case "periodEnd":
      return `End of ${periodName(e.quarter)}.`;
  }
}
