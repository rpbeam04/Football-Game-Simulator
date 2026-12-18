/**
 * The season loop: play each stage in order. A season is plain data (SeasonState),
 * so a multi-season dynasty can be a loop over createSeason() with offseason
 * steps between the seasons.
 */
import { simulateGame } from "../engine/game.ts";
import type { Config, Team } from "../engine/types.ts";
import type { GameRecord, ScheduledGame, SeasonData, SeasonFormat, SeasonState, Stage } from "./types.ts";

export const fbsTeams = (alignment: SeasonData["alignment"]) => [
  ...alignment.conferences.flatMap((c) => c.teams),
  ...alignment.independents,
];

/** A season ready to play, with the preseason poll made from roster talent alone. */
export function createSeason(format: SeasonFormat, data: SeasonData, seed: string): SeasonState {
  const { alignment, talent } = data;
  const first = format.ranking({ records: [], teams: fbsTeams(alignment), talent, history: [] });
  return { year: data.season, seed, alignment, talent, schedule: format.schedule(alignment, seed), records: [], polls: [first], played: 0 };
}

/** One stage per week of the regular season, then the format's postseason. */
export function stagesOf(season: SeasonState, format: SeasonFormat): Stage[] {
  const weeks = [...new Set(season.schedule.map((g) => g.stage))].map(
    (id): Stage => ({ id, name: `Week ${id.replace("week-", "")}`, poll: true, games: (s) => s.schedule.filter((g) => g.stage === id) }),
  );
  return [...weeks, ...format.postseason];
}

export const isOver = (season: SeasonState, format: SeasonFormat) => season.played >= stagesOf(season, format).length;

function play(game: ScheduledGame, round: number, season: SeasonState, teams: Map<string, Team>, config: Config): GameRecord {
  const home = teams.get(game.home);
  const away = teams.get(game.away);
  if (!home || !away) throw new Error(`Game ${game.id}: no team for ${!home ? game.home : game.away}`);
  const { game: result } = simulateGame(home, away, config, { seed: `${season.seed}:${game.id}`, neutralSite: game.neutral });
  const score = result.score;
  return { ...game, score: [score[0], score[1]], winner: score[0] > score[1] ? game.home : game.away, round };
}

/** Play the next stage and return its games. */
export function playNextStage(season: SeasonState, format: SeasonFormat, teams: Map<string, Team>, config: Config): GameRecord[] {
  const stage = stagesOf(season, format)[season.played];
  if (!stage) throw new Error("The season is over");
  const records = stage.games(season, format).map((game) => play(game, season.played, season, teams, config));
  season.records.push(...records);
  season.played += 1;
  if (stage.poll) {
    const ranked = format.ranking({ records: season.records, teams: fbsTeams(season.alignment), talent: season.talent, history: season.polls });
    season.polls.push(ranked);
  }
  return records;
}

export function simulateSeason(season: SeasonState, format: SeasonFormat, teams: Map<string, Team>, config: Config): SeasonState {
  while (!isOver(season, format)) playNextStage(season, format, teams, config);
  return season;
}
