/** Plain-text tables for the terminal. */
import type { TeamStats } from "../engine/boxScore.ts";
import type { PlayEvent, Team } from "../engine/types.ts";
import { describePlay, formatClock, periodName, situation } from "../text/describe.ts";

export function table(rows: (string | number)[][]): string {
  const widths = rows[0].map((_, col) => Math.max(...rows.map((row) => String(row[col]).length)));
  return rows
    .map((row) =>
      row.map((cell, col) => (col === 0 ? String(cell).padEnd(widths[col]) : String(cell).padStart(widths[col]))).join("  "),
    )
    .join("\n");
}

export function lineScore(teams: [Team, Team], stats: [TeamStats, TeamStats]): string {
  const overtime = stats[0].byQuarter.length > 4;
  const header = ["", "1", "2", "3", "4", ...(overtime ? ["OT"] : []), "F"];
  const row = (side: 0 | 1) => [teams[side].name, ...stats[side].byQuarter, stats[side].points];
  return table([header, row(1), row(0)]);
}

/** Away team in the first column, as on a scoreboard. */
export function statTable(teams: [Team, Team], stats: [TeamStats, TeamStats], decimals = 0): string {
  const n = (value: number) => value.toFixed(decimals);
  const line = (label: string, pick: (s: TeamStats) => string) => [label, pick(stats[1]), pick(stats[0])];
  return table([
    ["", teams[1].abbr, teams[0].abbr],
    line("Points", (s) => n(s.points)),
    line("First downs", (s) => n(s.firstDowns)),
    line("Total yards", (s) => n(s.rushYards + s.passYards - s.sackYards)),
    line("Plays", (s) => n(s.plays)),
    line("Rush att-yds", (s) => `${n(s.rushAttempts)}-${n(s.rushYards)}`),
    line("Comp-att", (s) => `${n(s.completions)}-${n(s.passAttempts)}`),
    line("Pass yards", (s) => n(s.passYards)),
    line("Sacks allowed", (s) => n(s.sacks)),
    line("Turnovers", (s) => n(s.turnovers)),
    line("3rd down", (s) => `${n(s.thirdDownConversions)}-${n(s.thirdDowns)}`),
    line("4th down", (s) => `${n(s.fourthDownConversions)}-${n(s.fourthDowns)}`),
    line("Penalties-yards", (s) => `${n(s.penalties)}-${n(s.penaltyYards)}`),
    line("Punts", (s) => n(s.punts)),
    line("Field goals", (s) => `${n(s.fieldGoalsMade)}-${n(s.fieldGoalsAttempted)}`),
    line("Possession", (s) => formatClock(Math.round(s.possessionSeconds))),
  ]);
}

export function scoringSummary(teams: [Team, Team], events: PlayEvent[]): string {
  const lines: string[] = [];
  let total = 0;
  for (const e of events) {
    const next = e.score[0] + e.score[1];
    const isTry = e.type === "extraPoint" || e.type === "twoPoint"; // show misses too
    if (next !== total || isTry) lines.push(logLine(teams, e, false));
    total = next;
  }
  return lines.join("\n");
}

export function playByPlay(teams: [Team, Team], events: PlayEvent[]): string {
  return events.map((e) => logLine(teams, e, true)).join("\n");
}

function logLine(teams: [Team, Team], e: PlayEvent, withSituation: boolean): string {
  if (e.type === "periodEnd") return `--- ${describePlay(e, teams)} ---`;
  const when = `${periodName(e.quarter).padEnd(3)} ${(e.quarter > 4 ? "" : formatClock(e.clock)).padStart(5)}`;
  const where = withSituation ? `  ${situation(e, teams).padEnd(22)}` : "";
  const score = `[${teams[1].abbr} ${e.score[1]}, ${teams[0].abbr} ${e.score[0]}]`;
  return `${when}${where}  ${describePlay(e, teams)} ${withSituation ? "" : score}`.trimEnd();
}
