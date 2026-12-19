/** Play the same matchup many times and summarize it. */
import { boxScore, type TeamStats } from "./boxScore.ts";
import { simulateGame } from "./game.ts";
import type { Config, GameStart, Team } from "./types.ts";

export interface SeriesResult {
  games: number;
  /** [home wins, away wins] */
  wins: [number, number];
  /** per-game averages for each side; byQuarter is left empty */
  average: [TeamStats, TeamStats];
  overtimeGames: number;
  /** final [home, away] score of every game */
  scores: [number, number][];
}

export function simulateSeries(
  home: Team,
  away: Team,
  config: Config,
  games: number,
  options: { seed?: number | string; neutralSite?: boolean; start?: GameStart } = {},
): SeriesResult {
  const wins: [number, number] = [0, 0];
  const totals: Record<string, number>[] = [{}, {}];
  let overtimeGames = 0;
  const scores: [number, number][] = [];

  for (let i = 0; i < games; i++) {
    const { game, events } = simulateGame(home, away, config, {
      seed: `${options.seed ?? 1}:${i}`,
      neutralSite: options.neutralSite,
      start: options.start,
    });
    scores.push([game.score[0], game.score[1]]);
    wins[game.score[0] > game.score[1] ? 0 : 1] += 1;
    if (game.quarter > 4) overtimeGames += 1;
    boxScore(events).forEach((stats, side) => {
      for (const [key, value] of Object.entries(stats)) {
        if (typeof value === "number") totals[side][key] = (totals[side][key] ?? 0) + value;
      }
    });
  }

  const average = totals.map((sum) => {
    const stats: Record<string, unknown> = { byQuarter: [] };
    for (const [key, value] of Object.entries(sum)) stats[key] = value / games;
    return stats as unknown as TeamStats;
  }) as [TeamStats, TeamStats];

  return { games, wins, average, overtimeGames, scores };
}
