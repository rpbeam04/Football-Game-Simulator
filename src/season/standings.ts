/** Naive conference standings. The real tiebreaker lists are on the backlog. */
import { createRng, random } from "../engine/rng.ts";
import type { Conference, GameRecord, StandingsRule } from "./types.ts";

interface Line {
  team: string;
  wins: number;
  games: number;
  margin: number;
  /** wins and games against the other teams in the same tie */
  headToHead: [number, number];
  draw: number;
}

const pct = (wins: number, games: number) => (games ? wins / games : 0);

/**
 * Conference win percentage first. Teams tied on it are sorted by their record
 * against each other, then conference point margin, then a seeded draw.
 */
export const naiveStandings: StandingsRule = (records, conference, seed) => {
  const members = new Set(conference.teams);
  const games = records.filter((r) => r.conference && members.has(r.home) && members.has(r.away));
  const rng = createRng(`${seed}:${conference.id}`);
  const lines: Line[] = conference.teams.map((team) => ({ team, wins: 0, games: 0, margin: 0, headToHead: [0, 0], draw: random(rng) }));
  const line = new Map(lines.map((l) => [l.team, l]));
  for (const game of games) {
    const [home, away] = [line.get(game.home)!, line.get(game.away)!];
    home.games += 1;
    away.games += 1;
    home.wins += game.winner === game.home ? 1 : 0;
    away.wins += game.winner === game.away ? 1 : 0;
    home.margin += game.score[0] - game.score[1];
    away.margin += game.score[1] - game.score[0];
  }

  lines.sort((a, b) => pct(b.wins, b.games) - pct(a.wins, a.games));
  const ordered: Line[] = [];
  for (let start = 0; start < lines.length; ) {
    let end = start + 1;
    while (end < lines.length && pct(lines[end].wins, lines[end].games) === pct(lines[start].wins, lines[start].games)) end++;
    ordered.push(...breakTie(lines.slice(start, end), games));
    start = end;
  }
  return ordered.map((l) => l.team);
};

function breakTie(tied: Line[], games: GameRecord[]): Line[] {
  if (tied.length === 1) return tied;
  const names = new Set(tied.map((l) => l.team));
  for (const l of tied) l.headToHead = [0, 0];
  for (const game of games) {
    if (!names.has(game.home) || !names.has(game.away)) continue;
    for (const l of tied) {
      if (l.team === game.home || l.team === game.away) {
        l.headToHead[1] += 1;
        l.headToHead[0] += game.winner === l.team ? 1 : 0;
      }
    }
  }
  return [...tied].sort(
    (a, b) =>
      pct(...b.headToHead) - pct(...a.headToHead) || b.margin - a.margin || a.draw - b.draw,
  );
}

/** The team at the top of each division, or the top two overall, as the conference's title game rule says. */
export function championshipTeams(conference: Conference, order: string[]): string[] {
  if (conference.championship === "divisionWinners" && conference.divisions) {
    return Object.values(conference.divisions)
      .map((members) => order.find((team) => members.includes(team))!)
      .sort((a, b) => order.indexOf(a) - order.indexOf(b));
  }
  return conference.championship ? order.slice(0, 2) : [];
}
