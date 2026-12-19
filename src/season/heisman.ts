/**
 * A naive Heisman model: a player's season production, scaled up for a winning team and a high poll place. The weights
 * are hand-set (not fitted to voting) and only read the player lines the season keeps; defenders and kickers are rated
 * on the same scale but rarely reach the top. Voting is before the bowls, so only games before the playoff count.
 */
import { shortName } from "../players/attribute.ts";
import type { PlayerLine } from "../players/types.ts";
import { playerTotals } from "./playerStats.ts";
import { beforePlayoff, record } from "./summary.ts";
import type { GameRecord } from "./types.ts";

export interface Finalist {
  player: PlayerLine;
  team: string;
  points: number;
  /** share of the finalists' points, as a stand-in for the share of the vote */
  share: number;
  /** one line of the numbers behind the vote, by what the player did most */
  summary: string;
}

const production = (p: PlayerLine) =>
  0.04 * p.passYards + 4 * p.passTouchdowns - 3 * p.interceptions +
  0.1 * p.rushYards + 6 * p.rushTouchdowns +
  0.1 * p.receivingYards + 6 * p.receivingTouchdowns +
  2 * p.sacks + 5 * p.picks + 0.15 * p.tackles;

/** A winning team and a top poll place make the same numbers count for more. */
const teamFactor = (wins: number, games: number, place: number) => (0.5 + (games ? wins / games : 0)) * (place <= 3 ? 1.3 : place <= 10 ? 1.2 : place <= 25 ? 1.1 : 1);

function summary(p: PlayerLine): string {
  const parts: string[] = [];
  if (p.attempts >= 50) parts.push(`${p.passYards.toLocaleString("en-US")} pass yds, ${p.passTouchdowns} TD, ${p.interceptions} INT`);
  if (p.carries >= 20) parts.push(`${p.rushYards.toLocaleString("en-US")} rush yds, ${p.rushTouchdowns} TD`);
  if (p.receptions >= 10) parts.push(`${p.receptions} rec, ${p.receivingYards.toLocaleString("en-US")} yds, ${p.receivingTouchdowns} TD`);
  if (!parts.length) parts.push(`${p.tackles} tackles, ${p.sacks} sacks, ${p.picks} INT`);
  return parts.slice(0, 2).join(" · ");
}

/** The best candidates from the games before the playoff, best first; `poll` is the poll that seeds the playoff. Empty without player lines. */
export function heismanFinalists(records: GameRecord[], poll: string[], limit = 5): Finalist[] {
  const games = records.filter(beforePlayoff);
  const rated = [...playerTotals(games)].flatMap(([team, lines]) => {
    const { wins, losses } = record(games, team);
    const place = poll.indexOf(team) + 1 || 999;
    const factor = teamFactor(wins, wins + losses, place);
    return Object.values(lines).map((player) => ({ player, team, points: production(player) * factor }));
  });
  const top = rated.sort((a, b) => b.points - a.points || a.player.name.localeCompare(b.player.name)).slice(0, limit);
  const total = top.reduce((sum, f) => sum + f.points, 0);
  return top.map((f) => ({ ...f, share: total ? f.points / total : 0, summary: summary(f.player) }));
}

export const finalistName = (f: Finalist) => shortName(f.player.name);
