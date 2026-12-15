/** Plain-text tables for the terminal. */
import type { TeamStats } from "../engine/boxScore.ts";
import type { PlayEvent, Team } from "../engine/types.ts";
import { describePlay, formatClock, periodName, situation } from "../text/describe.ts";
import { scoringPlays, statLines } from "../text/stats.ts";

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
  return table([
    ["", teams[1].abbr, teams[0].abbr],
    ...statLines(decimals).map(([label, pick]) => [label, pick(stats[1]), pick(stats[0])]),
  ]);
}

export function scoringSummary(teams: [Team, Team], events: PlayEvent[]): string {
  return scoringPlays(events)
    .map((e) => logLine(teams, e, false))
    .join("\n");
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
