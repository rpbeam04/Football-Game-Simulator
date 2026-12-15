/** Team statistics derived purely from the list of play events. */
import type { PlayEvent, Side } from "./types.ts";

export interface TeamStats {
  points: number;
  /** Q1-Q4, then one entry for all overtime */
  byQuarter: number[];
  plays: number;
  rushAttempts: number;
  rushYards: number;
  rushTouchdowns: number;
  completions: number;
  passAttempts: number;
  passYards: number;
  passTouchdowns: number;
  interceptions: number;
  sacks: number;
  sackYards: number;
  fumblesLost: number;
  turnovers: number;
  firstDowns: number;
  thirdDowns: number;
  thirdDownConversions: number;
  fourthDowns: number;
  fourthDownConversions: number;
  punts: number;
  penalties: number;
  penaltyYards: number;
  fieldGoalsMade: number;
  fieldGoalsAttempted: number;
  possessionSeconds: number;
  drives: number;
  /** where those drives began, in yards from the team's own goal line, added up */
  startYards: number;
}

export function boxScore(events: PlayEvent[]): [TeamStats, TeamStats] {
  const stats: [TeamStats, TeamStats] = [emptyStats(), emptyStats()];
  let score: [number, number] = [0, 0];
  let drive = ""; // who has the ball, and in which overtime period

  for (const e of events) {
    for (const side of [0, 1] as Side[]) {
      const column = Math.min(e.quarter, 5) - 1;
      stats[side].byQuarter[column] = (stats[side].byQuarter[column] ?? 0) + e.score[side] - score[side];
      stats[side].points = e.score[side];
    }
    score = e.score;
    if (e.type === "periodEnd") continue;

    const team = stats[e.offense];
    // a drive begins with the first snap after a kickoff or a change of possession
    if (e.type === "kickoff") drive = "";
    else if (e.type !== "extraPoint" && e.type !== "twoPoint") {
      const current = `${e.offense}:${Math.max(e.quarter - 4, 0)}`;
      if (current !== drive) {
        team.drives += 1;
        team.startYards += 100 - e.yardsToGoal;
        drive = current;
      }
    }
    team.possessionSeconds += e.seconds;
    if (e.penalty) {
      stats[e.penalty.on].penalties += 1;
      stats[e.penalty.on].penaltyYards += e.penalty.yards;
      if (e.type === "penalty" && e.firstDown) team.firstDowns += 1;
    }
    if (e.type === "punt") team.punts += 1;
    if (e.type === "fieldGoal") {
      team.fieldGoalsAttempted += 1;
      if (e.result === "good") team.fieldGoalsMade += 1;
    }
    if (e.type !== "rush" && e.type !== "pass" && e.type !== "sack" && e.type !== "kneel") continue;

    const touchdown = e.touchdown === e.offense;
    const lost = e.result === "fumble" || e.result === "interception";
    team.plays += 1;
    if (e.type === "rush" || e.type === "kneel") {
      team.rushAttempts += 1;
      team.rushYards += e.yards;
      if (touchdown) team.rushTouchdowns += 1;
    } else if (e.type === "sack") {
      team.sacks += 1;
      team.sackYards -= e.yards;
    } else {
      team.passAttempts += 1;
      // a fumble on a pass play happens after the catch
      if (e.result === "complete" || e.result === "fumble") {
        team.completions += 1;
        team.passYards += e.yards;
        if (touchdown) team.passTouchdowns += 1;
      }
      if (e.result === "interception") team.interceptions += 1;
    }
    if (e.result === "fumble") team.fumblesLost += 1;
    if (lost) team.turnovers += 1;

    // a first down handed over by a penalty is not a third or fourth down conversion
    const converted = !lost && (touchdown || (e.firstDown && (!e.penalty || e.yards >= e.distance)));
    if (!lost && (e.firstDown || touchdown)) team.firstDowns += 1;
    if (e.down === 3) {
      team.thirdDowns += 1;
      if (converted) team.thirdDownConversions += 1;
    } else if (e.down === 4) {
      team.fourthDowns += 1;
      if (converted) team.fourthDownConversions += 1;
    }
  }
  return stats;
}

function emptyStats(): TeamStats {
  return {
    points: 0, byQuarter: [0, 0, 0, 0], plays: 0,
    rushAttempts: 0, rushYards: 0, rushTouchdowns: 0,
    completions: 0, passAttempts: 0, passYards: 0, passTouchdowns: 0, interceptions: 0,
    sacks: 0, sackYards: 0, fumblesLost: 0, turnovers: 0,
    firstDowns: 0, thirdDowns: 0, thirdDownConversions: 0, fourthDowns: 0, fourthDownConversions: 0,
    punts: 0, penalties: 0, penaltyYards: 0, fieldGoalsMade: 0, fieldGoalsAttempted: 0, possessionSeconds: 0,
    drives: 0, startYards: 0,
  };
}
