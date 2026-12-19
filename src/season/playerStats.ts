/** Player statistics for a season so far, and the categories they are ranked in. */
import type { PlayerLine, PlayerLines } from "../players/types.ts";
import type { GameRecord } from "./types.ts";

const COUNTS = [
  "completions", "attempts", "passYards", "passTouchdowns", "interceptions", "carries", "rushYards", "rushTouchdowns",
  "receptions", "targets", "receivingYards", "receivingTouchdowns", "tackles", "sacks", "picks",
  "fieldGoalsMade", "fieldGoalsAttempted", "extraPointsMade", "extraPointsAttempted", "punts",
] as const;

/** Season totals by team id, then player name, for the games that have player lines. */
export function playerTotals(records: GameRecord[]): Map<string, PlayerLines> {
  const totals = new Map<string, PlayerLines>();
  for (const game of records) {
    if (!game.players) continue;
    ([[game.home, 0], [game.away, 1]] as const).forEach(([team, side]) => {
      const lines = totals.get(team) ?? {};
      for (const line of Object.values(game.players![side])) {
        const total = (lines[line.name] ??= { ...line, team, ...Object.fromEntries(COUNTS.map((k) => [k, 0])) });
        for (const key of COUNTS) total[key] += line[key];
      }
      totals.set(team, lines);
    });
  }
  return totals;
}

export interface PlayerCategory {
  id: string;
  label: string;
  /** the columns shown: header and value for each */
  columns: [string, (p: PlayerLine) => string][];
  /** ranked by this, highest first */
  value: (p: PlayerLine) => number;
}

export const PLAYER_CATEGORIES: PlayerCategory[] = [
  { id: "passYards", label: "Passing yards", value: (p) => p.passYards,
    columns: [["C/ATT", (p) => `${p.completions}/${p.attempts}`], ["YDS", (p) => String(p.passYards)], ["TD", (p) => String(p.passTouchdowns)], ["INT", (p) => String(p.interceptions)]] },
  { id: "rushYards", label: "Rushing yards", value: (p) => p.rushYards,
    columns: [["CAR", (p) => String(p.carries)], ["YDS", (p) => String(p.rushYards)], ["AVG", (p) => (p.carries ? p.rushYards / p.carries : 0).toFixed(1)], ["TD", (p) => String(p.rushTouchdowns)]] },
  { id: "receivingYards", label: "Receiving yards", value: (p) => p.receivingYards,
    columns: [["REC", (p) => String(p.receptions)], ["YDS", (p) => String(p.receivingYards)], ["TD", (p) => String(p.receivingTouchdowns)]] },
  { id: "receptions", label: "Receptions", value: (p) => p.receptions,
    columns: [["REC", (p) => String(p.receptions)], ["YDS", (p) => String(p.receivingYards)], ["TD", (p) => String(p.receivingTouchdowns)]] },
  { id: "touchdowns", label: "Touchdowns", value: (p) => p.passTouchdowns + p.rushTouchdowns + p.receivingTouchdowns,
    columns: [["PASS", (p) => String(p.passTouchdowns)], ["RUSH", (p) => String(p.rushTouchdowns)], ["REC", (p) => String(p.receivingTouchdowns)]] },
  { id: "tackles", label: "Tackles", value: (p) => p.tackles, columns: [["TKL", (p) => String(p.tackles)], ["SACK", (p) => String(p.sacks)]] },
  { id: "sacks", label: "Sacks", value: (p) => p.sacks, columns: [["SACK", (p) => String(p.sacks)], ["TKL", (p) => String(p.tackles)]] },
  { id: "picks", label: "Interceptions", value: (p) => p.picks, columns: [["INT", (p) => String(p.picks)], ["TKL", (p) => String(p.tackles)]] },
  { id: "fieldGoals", label: "Field goals made", value: (p) => p.fieldGoalsMade,
    columns: [["FG", (p) => `${p.fieldGoalsMade}/${p.fieldGoalsAttempted}`], ["XP", (p) => `${p.extraPointsMade}/${p.extraPointsAttempted}`]] },
];

/** The best players in a category, from the given teams (all when none are given). Ties go to the earlier name. */
export function leaders(totals: Map<string, PlayerLines>, category: PlayerCategory, teams?: string[], limit = 25): PlayerLine[] {
  const players = [...totals].filter(([team]) => !teams || teams.includes(team)).flatMap(([, lines]) => Object.values(lines));
  return players
    .filter((p) => category.value(p) > 0)
    .sort((a, b) => category.value(b) - category.value(a) || a.name.localeCompare(b.name))
    .slice(0, limit);
}
