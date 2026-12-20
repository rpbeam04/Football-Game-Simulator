/** Numbers any front end shows about a season in progress or finished. */
import type { Conference, GameRecord, SeasonFormat, SeasonState } from "./types.ts";

/** A regular-season game: a numbered week, or a late week such as Army-Navy. */
export const isRegular = (r: GameRecord) => /^(week|late)-/.test(r.stage);
export const beforePlayoff = (r: GameRecord) => !/^(cfp-|bowls|nfl-)/.test(r.stage);

export function record(records: GameRecord[], team: string): { wins: number; losses: number; ties: number } {
  const games = records.filter((r) => r.home === team || r.away === team);
  const wins = games.filter((r) => r.winner === team).length;
  const ties = games.filter((r) => r.winner === "").length;
  return { wins, losses: games.length - wins - ties, ties };
}

export const text = ({ wins, losses, ties }: { wins: number; losses: number; ties: number }) => `${wins}-${losses}${ties ? `-${ties}` : ""}`;

/**
 * A conference from first to last, with conference and regular-season records. In a conference with divisions each row also
 * has its division name and its record in games against its own division.
 */
export function conferenceTable(season: SeasonState, format: SeasonFormat, conference: Conference) {
  const regular = season.records.filter(isRegular);
  const order = format.standings(regular, conference, season.seed);
  const divisionOf = (team: string) => Object.entries(conference.divisions ?? {}).find(([, members]) => members.includes(team))?.[0] ?? "";
  return order.map((team) => {
    const division = divisionOf(team);
    return {
      team,
      division,
      conference: text(record(regular.filter((r) => r.conference), team)),
      inDivision: text(record(regular.filter((r) => r.conference && division && divisionOf(r.home) === division && divisionOf(r.away) === division), team)),
      overall: text(record(regular, team)),
    };
  });
}

/** The latest poll's top teams with their records. Before the playoff this is the poll that seeds it. */
export function topOfPoll(season: SeasonState, count = 25) {
  const records = season.records.filter(beforePlayoff);
  return season.polls.at(-1)!.slice(0, count).map((team, i) => ({ rank: i + 1, team, record: text(record(records, team)) }));
}

/** The champion once the final has been played. */
export const champion = (season: SeasonState) => season.records.find((r) => r.stage === "cfp-final" || r.stage === "nfl-super-bowl")?.winner;
