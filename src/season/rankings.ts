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
  /** weight on the average roster talent of a team's opponents */
  schedule: number;
  margin: number;
  previous: number;
  /** the roster talent an FCS opponent counts as in strength of schedule */
  fcsTalent: number;
  rankedWins: number;
  badLosses: number;
  lastMargin: number;
  /** times the number of losses squared: each further loss costs a team more than the one before */
  lossesSq: number;
  /** added to the score of a team that won its conference championship game (only counts once it is played) */
  champion: number;
  /** added to the score of every team in the conference (by name): the AP ranks the SEC lower and the Big 12 higher than talent and schedule say */
  conference: Record<string, number>;
  /** preseason poll: weight on roster talent */
  preTalent: number;
  /** preseason poll: weight on where the team finished last season */
  carry: number;
  /** preseason poll: weight on the share of last season's usage that returns, relative to the average team */
  returning: number;
}

/** 1 for first place down to 1/25 for 25th; teams outside the top 25 get nothing. */
const placeScores = (order: string[]) => new Map(order.slice(0, TOP).map((t, i) => [t, (TOP - i) / TOP]));

/**
 * Head to head: when two teams that played each other are ranked next to each
 * other, the winner goes first if the loser's record is no better than the winner's
 * (the same record, or the lower-ranked team's is better). When two teams split their games
 * (a regular season game, then a championship rematch) the later game counts. Fixing one pair
 * can create another, so it repeats until nothing moves.
 */
export function honorHeadToHead(order: string[], records: GameRecord[]): string[] {
  const results = new Map<string, number>(); // "a|b" -> how many more times a beat b
  const latest = new Map<string, string>(); // "a|b" -> who won the most recent game between them (records are in order)
  const tally = new Map<string, { wins: number; games: number }>();
  for (const game of records) {
    const loser = game.winner === game.home ? game.away : game.home;
    latest.set(`${game.winner}|${loser}`, game.winner);
    latest.set(`${loser}|${game.winner}`, game.winner);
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
      const net = results.get(`${below}|${above}`);
      const beatThem = net !== undefined && (net > 0 || (net === 0 && latest.get(`${below}|${above}`) === below));
      if (beatThem && winPct(below) >= winPct(above)) {
        [ranked[i], ranked[i + 1]] = [below, above];
        moved = true;
      }
    }
    if (!moved) break;
  }
  return ranked;
}

/**
 * Teams that did not play in the latest stage keep their order relative to each other. Their results have not
 * changed, so nothing should reorder them; only teams that played can pass them. Without this the previous-poll
 * term keeps moving idle teams for a week or two after a result (and in a week with almost no games, such as
 * Army-Navy's). The real AP almost never reorders two teams that were both idle (1 to 2% of pairs; the model did 8 to 14%).
 */
export function holdIdleTeams(order: string[], records: GameRecord[], history: string[][]): string[] {
  const played = new Set<string>();
  for (const game of records) if (game.round === history.length - 1) played.add(game.home).add(game.away);
  const before = new Map(history[history.length - 1].map((t, i) => [t, i]));
  const idle = order.filter((t) => !played.has(t)).sort((a, b) => before.get(a)! - before.get(b)!);
  let next = 0;
  return order.map((t) => (played.has(t) ? t : idle[next++]));
}

/**
 * A model of the AP poll. Before the season, a team's score is its roster talent plus where it finished last
 * season (the final poll of the year before) plus how much of last season's usage returns. Then early on a team's score is mostly roster talent; the
 * weight on talent is h / (h + games), so results take over as games are played.
 * Results are win percentage, strength of schedule (opponents' roster talent, so a
 * weak conference counts against a team), margin, wins over teams ranked at the time, losses to unranked teams, and the latest game. Last week's
 * poll position also counts, because voters move teams slowly. Teams that did not play keep
 * their order (holdIdleTeams) and head to head then settles neighbors (honorHeadToHead);
 * these two rules are not part of the fit.
 */
export function apRanking(p: ApParams, options: { headToHead?: boolean; idleHold?: boolean } = {}): RankingRule {
  return ({ records, teams, talent, history, lastFinal = [], returning = {}, conferences = {} }) => {
    if (history.length === 0) {
      const last = placeScores(lastFinal);
      const preseason = (team: string) =>
        p.preTalent * (talent[team] ?? 0) + p.carry * (last.get(team) ?? 0) + p.returning * (returning[team] ?? 0);
      return [...teams].sort((a, b) => preseason(b) - preseason(a) || a.localeCompare(b));
    }
    const fbs = new Set(teams);
    const lines = new Map(teams.map((t) => [t, { games: 0, wins: 0, margin: 0, opponents: 0, fcs: 0, ranked: 0, bad: 0, last: 0 }]));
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
        if (fbs.has(opponent)) line.opponents += talent[opponent] ?? 0;
        else line.fcs += 1;
        line.ranked += own > other && before.has(opponent) ? 1 : 0;
        line.bad += own < other && !before.has(opponent) ? 1 : 0;
        line.last = Math.max(-LAST_MARGIN_CAP, Math.min(LAST_MARGIN_CAP, (own - other) / 10));
      }
    }
    const previous = placeScores(history.at(-1) ?? []);
    const champions = new Set(records.filter((g) => g.stage === "championships").map((g) => g.winner));

    const score = (team: string) => {
      const line = lines.get(team)!;
      const weight = p.h / (p.h + line.games); // on talent
      const record = (line.games ? line.wins / line.games : 0) - 0.5;
      const schedule = line.games ? (line.opponents + p.fcsTalent * line.fcs) / line.games : 0;
      const margin = line.games ? line.margin / line.games : 0;
      const resume =
        p.win * record + p.schedule * schedule + (p.margin * margin) / 10 +
        p.rankedWins * line.ranked + p.badLosses * line.bad + p.lastMargin * line.last + p.lossesSq * (line.games - line.wins) ** 2;
      return (
        weight * p.talent * (talent[team] ?? 0) + (1 - weight) * resume + p.previous * (previous.get(team) ?? 0) +
        (p.conference[conferences[team]] ?? 0) + (champions.has(team) ? p.champion : 0)
      );
    };
    const scored = new Map(teams.map((t) => [t, score(t)]));
    const order = [...teams].sort((a, b) => scored.get(b)! - scored.get(a)! || a.localeCompare(b));
    const held = options.idleHold === false ? order : holdIdleTeams(order, records, history);
    return options.headToHead === false ? held : honorHeadToHead(held, records);
  };
}
