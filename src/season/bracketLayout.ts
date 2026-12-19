/** Where each game of a postseason bracket sits: a row, and the round's column. Shared by the page and the shareable picture. */
import type { Match, Postseason } from "./postseason.ts";

export interface BracketLayout {
  /** the row of each game by id: games with no earlier game take the next row, others sit halfway between the games feeding them */
  row: Map<string, number>;
  /** how many rows the bracket needs */
  rows: number;
  column: (m: Match) => number;
  /** the games whose winners play in this one */
  feeders: (m: Match) => Match[];
}

export function bracketLayout(spec: Postseason): BracketLayout {
  const matches = new Map(spec.matches.map((m) => [m.id, m]));
  const feeders = (m: Match) => [m.a, m.b].flatMap((s) => ("winner" in s ? [matches.get(s.winner)!] : []));
  const row = new Map<string, number>();
  let next = 0;
  const place = (m: Match): number => {
    const feed = feeders(m);
    const y = feed.length ? feed.map(place).reduce((x, z) => x + z, 0) / feed.length : next++;
    row.set(m.id, y);
    return y;
  };
  place(spec.matches.at(-1)!);
  return { row, rows: next, column: (m) => spec.rounds.findIndex((r) => r.id === m.stage), feeders };
}
