/** Player box score tables, shared by the web page and the command line. */
import { shortName } from "../players/attribute.ts";
import type { PlayerLine, PlayerLines } from "../players/types.ts";

export interface PlayerTable {
  title: string;
  header: string[];
  rows: string[][];
}

const tables: { title: string; header: string[]; has: (p: PlayerLine) => boolean; sort: (p: PlayerLine) => number; row: (p: PlayerLine) => string[] }[] = [
  { title: "Passing", header: ["", "C/ATT", "YDS", "TD", "INT"], has: (p) => p.attempts > 0, sort: (p) => p.passYards,
    row: (p) => [`${p.completions}/${p.attempts}`, String(p.passYards), String(p.passTouchdowns), String(p.interceptions)] },
  { title: "Rushing", header: ["", "CAR", "YDS", "AVG", "TD"], has: (p) => p.carries > 0, sort: (p) => p.rushYards,
    row: (p) => [String(p.carries), String(p.rushYards), (p.rushYards / p.carries).toFixed(1), String(p.rushTouchdowns)] },
  { title: "Receiving", header: ["", "REC", "TGT", "YDS", "TD"], has: (p) => p.targets > 0, sort: (p) => p.receivingYards,
    row: (p) => [String(p.receptions), String(p.targets), String(p.receivingYards), String(p.receivingTouchdowns)] },
  { title: "Defense", header: ["", "TKL", "SACK", "INT"], has: (p) => p.tackles > 0 || p.picks > 0, sort: (p) => p.tackles + 3 * p.picks,
    row: (p) => [String(p.tackles), String(p.sacks), String(p.picks)] },
  { title: "Kicking", header: ["", "FG", "XP", "PUNTS"], has: (p) => p.fieldGoalsAttempted + p.extraPointsAttempted + p.punts > 0, sort: (p) => p.fieldGoalsMade,
    row: (p) => [`${p.fieldGoalsMade}/${p.fieldGoalsAttempted}`, `${p.extraPointsMade}/${p.extraPointsAttempted}`, String(p.punts)] },
];

/** The tables with at least one player, each best first. */
export function playerTables(lines: PlayerLines): PlayerTable[] {
  const players = Object.values(lines);
  return tables.flatMap((t) => {
    const rows = players.filter(t.has).sort((a, b) => t.sort(b) - t.sort(a) || a.name.localeCompare(b.name));
    return rows.length ? [{ title: t.title, header: t.header, rows: rows.map((p) => [shortName(p.name), ...t.row(p)]) }] : [];
  });
}
