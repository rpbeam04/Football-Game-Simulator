/** Naive national ranking: record, then average margin, then team id. */
import type { GameRecord, RankingRule } from "./types.ts";

export const naiveRanking: RankingRule = (records, teams) => {
  const tally = new Map(teams.map((t) => [t, { wins: 0, games: 0, margin: 0 }]));
  for (const game of records) {
    for (const [team, own, other] of [
      [game.home, game.score[0], game.score[1]],
      [game.away, game.score[1], game.score[0]],
    ] as const) {
      const line = tally.get(team);
      if (!line) continue; // an FCS opponent
      line.games += 1;
      line.wins += game.winner === team ? 1 : 0;
      line.margin += own - other;
    }
  }
  const score = (team: string) => {
    const { wins, games, margin } = tally.get(team)!;
    return [games ? wins / games : 0, games ? margin / games : 0];
  };
  return [...teams].sort((a, b) => {
    const [x, y] = [score(a), score(b)];
    return y[0] - x[0] || y[1] - x[1] || a.localeCompare(b);
  });
};
