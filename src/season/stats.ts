/** Team statistics for a season so far, and the categories they are ranked in. */
import type { TeamStats } from "../engine/boxScore.ts";
import type { GameRecord } from "./types.ts";

/** Everything a team and its opponents did, added up over the games played. */
export interface Totals {
  games: number;
  own: TeamStats;
  allowed: TeamStats;
}

const empty = (): TeamStats => ({
  points: 0, byQuarter: [], plays: 0, rushAttempts: 0, rushYards: 0, rushTouchdowns: 0, completions: 0,
  passAttempts: 0, passYards: 0, passTouchdowns: 0, interceptions: 0, sacks: 0, sackYards: 0, fumblesLost: 0,
  turnovers: 0, firstDowns: 0, thirdDowns: 0, thirdDownConversions: 0, fourthDowns: 0, fourthDownConversions: 0,
  punts: 0, penalties: 0, penaltyYards: 0, fieldGoalsMade: 0, fieldGoalsAttempted: 0, possessionSeconds: 0,
  drives: 0, startYards: 0,
});

function add(total: TeamStats, game: TeamStats): void {
  for (const key of Object.keys(total) as (keyof TeamStats)[]) {
    if (key !== "byQuarter") (total[key] as number) += game[key] as number;
  }
}

/** By team id, for the games that have box scores. */
export function teamTotals(records: GameRecord[]): Map<string, Totals> {
  const totals = new Map<string, Totals>();
  for (const game of records) {
    if (!game.stats) continue;
    ([[game.home, 0], [game.away, 1]] as const).forEach(([team, side]) => {
      const line = totals.get(team) ?? { games: 0, own: empty(), allowed: empty() };
      line.games += 1;
      add(line.own, game.stats![side]);
      add(line.allowed, game.stats![1 - side]);
      totals.set(team, line);
    });
  }
  return totals;
}

export interface Category {
  id: string;
  label: string;
  group: "Offense" | "Defense" | "Other";
  /** which end of the list is best */
  best: "high" | "low";
  decimals: number;
  value: (t: Totals) => number;
}

const yards = (s: TeamStats) => s.rushYards + s.passYards - s.sackYards;
const perGame = (pick: (t: Totals) => number): ((t: Totals) => number) => (t) => (t.games ? pick(t) / t.games : 0);
const ratio = (top: (t: Totals) => number, bottom: (t: Totals) => number) => (t: Totals) => (bottom(t) ? top(t) / bottom(t) : 0);

export const CATEGORIES: Category[] = [
  { id: "scoringOffense", label: "Scoring offense (points per game)", group: "Offense", best: "high", decimals: 1, value: perGame((t) => t.own.points) },
  { id: "totalOffense", label: "Total offense (yards per game)", group: "Offense", best: "high", decimals: 1, value: perGame((t) => yards(t.own)) },
  { id: "rushOffense", label: "Rushing offense (yards per game)", group: "Offense", best: "high", decimals: 1, value: perGame((t) => t.own.rushYards) },
  { id: "passOffense", label: "Passing offense (yards per game)", group: "Offense", best: "high", decimals: 1, value: perGame((t) => t.own.passYards) },
  { id: "yardsPerPlay", label: "Yards per play", group: "Offense", best: "high", decimals: 2, value: ratio((t) => yards(t.own), (t) => t.own.plays) },
  { id: "thirdDown", label: "Third down conversion %", group: "Offense", best: "high", decimals: 1, value: (t) => (t.own.thirdDowns ? (100 * t.own.thirdDownConversions) / t.own.thirdDowns : 0) },
  { id: "sacksAllowed", label: "Sacks allowed (per game)", group: "Offense", best: "low", decimals: 2, value: perGame((t) => t.own.sacks) },
  { id: "scoringDefense", label: "Scoring defense (points allowed per game)", group: "Defense", best: "low", decimals: 1, value: perGame((t) => t.allowed.points) },
  { id: "totalDefense", label: "Total defense (yards allowed per game)", group: "Defense", best: "low", decimals: 1, value: perGame((t) => yards(t.allowed)) },
  { id: "rushDefense", label: "Rushing defense (yards allowed per game)", group: "Defense", best: "low", decimals: 1, value: perGame((t) => t.allowed.rushYards) },
  { id: "passDefense", label: "Passing defense (yards allowed per game)", group: "Defense", best: "low", decimals: 1, value: perGame((t) => t.allowed.passYards) },
  { id: "sacks", label: "Sacks (per game)", group: "Defense", best: "high", decimals: 2, value: perGame((t) => t.allowed.sacks) },
  { id: "takeaways", label: "Takeaways (per game)", group: "Defense", best: "high", decimals: 2, value: perGame((t) => t.allowed.turnovers) },
  { id: "turnoverMargin", label: "Turnover margin (per game)", group: "Other", best: "high", decimals: 2, value: perGame((t) => t.allowed.turnovers - t.own.turnovers) },
  { id: "penaltyYards", label: "Penalty yards (per game)", group: "Other", best: "low", decimals: 1, value: perGame((t) => t.own.penaltyYards) },
  { id: "fieldPosition", label: "Average starting field position (yard line)", group: "Other", best: "high", decimals: 1, value: ratio((t) => t.own.startYards, (t) => t.own.drives) },
];

/** The teams with a value in this category, best first. Ties go to the earlier name. */
export function rankTeams(totals: Map<string, Totals>, category: Category, teams: string[]): { team: string; value: number }[] {
  const rows = teams.filter((t) => totals.has(t)).map((team) => ({ team, value: category.value(totals.get(team)!) }));
  const sign = category.best === "high" ? -1 : 1;
  return rows.sort((a, b) => sign * (a.value - b.value) || a.team.localeCompare(b.team));
}
