/** Rankings: a naive one by record, and a model of the AP poll fitted by scripts/fit_ranking.py. */
import type { GameRecord, RankingRule } from "./types.ts";

const TOP = 25;
const LAST_MARGIN_CAP = 3; // in tens of points

/** Record, then average margin, then team id. Ignores talent and earlier polls. */
export const naiveRanking: RankingRule = ({ records, teams }) => {
  const tally = new Map(teams.map((t) => [t, { wins: 0, games: 0, margin: 0 }]));
  for (const game of records) {
    for (const [team, own, other] of sides(game)) {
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

/** [team, its points, the other team's points] for both teams in a game. */
const sides = (game: GameRecord) =>
  [
    [game.home, game.score[0], game.score[1]],
    [game.away, game.score[1], game.score[0]],
  ] as const;

/** data/ranking.json, written by scripts/fit_ranking.py. */
export interface ApParams {
  /** games at which talent and results count equally */
  h: number;
  talent: number;
  win: number;
  sos: number;
  winBySos: number;
  margin: number;
  previous: number;
  /** the win percentage an FCS opponent counts as in strength of schedule */
  fcsWinPct: number;
  rankedWins: number;
  badLosses: number;
  lastMargin: number;
}

/**
 * Head to head: when two teams that played each other are ranked next to each
 * other, the winner goes first if the loser's record is no better than the winner's
 * (the same record, or the lower-ranked team's is better). Fixing one pair can create
 * another, so it repeats until nothing moves.
 */
export function honorHeadToHead(order: string[], records: GameRecord[]): string[] {
  const results = new Map<string, number>(); // "a|b" -> how many more times a beat b
  const tally = new Map<string, { wins: number; games: number }>();
  for (const game of records) {
    const loser = game.winner === game.home ? game.away : game.home;
    results.set(`${game.winner}|${loser}`, (results.get(`${game.winner}|${loser}`) ?? 0) + 1);
    results.set(`${loser}|${game.winner}`, (results.get(`${loser}|${game.winner}`) ?? 0) - 1);
    for (const team of [game.home, game.away]) {
      const line = tally.get(team) ?? { wins: 0, games: 0 };
      line.games += 1;
      line.wins += team === game.winner ? 1 : 0;
      tally.set(team, line);
    }
  }
  const winPct = (team: string) => {
    const line = tally.get(team);
    return line ? line.wins / line.games : 0;
  };

  const ranked = [...order];
  // each swap puts a winner above the team it beat, and pairs can only be undone by a different result, so this ends
  for (let pass = 0; pass < ranked.length; pass++) {
    let moved = false;
    for (let i = 0; i + 1 < ranked.length; i++) {
      const [above, below] = [ranked[i], ranked[i + 1]];
      if ((results.get(`${below}|${above}`) ?? 0) > 0 && winPct(below) >= winPct(above)) {
        [ranked[i], ranked[i + 1]] = [below, above];
        moved = true;
      }
    }
    if (!moved) break;
  }
  return ranked;
}

/**
 * A model of the AP poll. Early on a team's score is mostly roster talent; the
 * weight on talent is h / (h + games), so results take over as games are played.
 * Results are win percentage, strength of schedule, margin, wins over teams
 * ranked at the time, losses to unranked teams, and the latest game. Last week's
 * poll position also counts, because voters move teams slowly. Head to head then
 * settles neighbors (honorHeadToHead); this rule is not part of the fit.
 */
export function apRanking(p: ApParams, options: { headToHead?: boolean } = {}): RankingRule {
  return ({ records, teams, talent, history }) => {
    const fbs = new Set(teams);
    const lines = new Map(teams.map((t) => [t, { games: 0, wins: 0, margin: 0, sos: 0, fcs: 0, ranked: 0, bad: 0, last: 0 }]));
    for (const game of records) {
      for (const [team, own, other] of sides(game)) {
        const line = lines.get(team);
        if (!line) continue;
        line.games += 1;
        line.wins += own > other ? 1 : 0;
        line.margin += own - other;
      }
    }
    for (const game of records) {
      const before = new Set((history[game.round] ?? []).slice(0, TOP));
      for (const [team, own, other] of sides(game)) {
        const line = lines.get(team);
        if (!line) continue;
        const opponent = team === game.home ? game.away : game.home;
        if (!fbs.has(opponent)) line.fcs += 1;
        else {
          // the opponent's record without its game against this team
          const them = lines.get(opponent)!;
          const games = them.games - 1;
          line.sos += games > 0 ? (them.wins - (own < other ? 1 : 0)) / games : 0.5;
        }
        line.ranked += own > other && before.has(opponent) ? 1 : 0;
        line.bad += own < other && !before.has(opponent) ? 1 : 0;
        line.last = Math.max(-LAST_MARGIN_CAP, Math.min(LAST_MARGIN_CAP, (own - other) / 10));
      }
    }
    const previous = new Map((history.at(-1) ?? []).slice(0, TOP).map((t, i) => [t, (TOP - i) / TOP]));
    const fcs = Math.max(0, Math.min(1, p.fcsWinPct));

    const score = (team: string) => {
      const line = lines.get(team)!;
      const weight = p.h / (p.h + line.games); // on talent
      const record = (line.games ? line.wins / line.games : 0) - 0.5;
      const sos = (line.games ? (line.sos + fcs * line.fcs) / line.games : 0.5) - 0.5;
      const margin = line.games ? line.margin / line.games : 0;
      const resume =
        p.win * record + p.sos * sos + p.winBySos * record * sos + (p.margin * margin) / 10 +
        p.rankedWins * line.ranked + p.badLosses * line.bad + p.lastMargin * line.last;
      return weight * p.talent * (talent[team] ?? 0) + (1 - weight) * resume + p.previous * (previous.get(team) ?? 0);
    };
    const scored = new Map(teams.map((t) => [t, score(t)]));
    const order = [...teams].sort((a, b) => scored.get(b)! - scored.get(a)! || a.localeCompare(b));
    return options.headToHead === false ? order : honorHeadToHead(order, records);
  };
}
