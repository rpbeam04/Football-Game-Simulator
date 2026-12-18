/**
 * The season loop: play each stage in order. A season is plain data (SeasonState),
 * so a multi-season dynasty can be a loop over createSeason() with offseason
 * steps between the seasons.
 */
import { simulateGame } from "../engine/game.ts";
import type { Config, Team } from "../engine/types.ts";
import type { Alignment, GameRecord, ScheduledGame, SeasonFormat, SeasonState, Stage } from "./types.ts";

export function createSeason(format: SeasonFormat, alignment: Alignment, year: number, seed: string): SeasonState {
  return { year, seed, alignment, schedule: format.schedule(alignment, seed), records: [], played: 0 };
}

/** One stage per week of the regular season, then the format's postseason. */
export function stagesOf(season: SeasonState, format: SeasonFormat): Stage[] {
  const weeks = [...new Set(season.schedule.map((g) => g.stage))].map(
    (id): Stage => ({ id, name: `Week ${id.replace("week-", "")}`, games: (s) => s.schedule.filter((g) => g.stage === id) }),
  );
  return [...weeks, ...format.postseason];
}

export const isOver = (season: SeasonState, format: SeasonFormat) => season.played >= stagesOf(season, format).length;

function play(game: ScheduledGame, season: SeasonState, teams: Map<string, Team>, config: Config): GameRecord {
  const home = teams.get(game.home);
  const away = teams.get(game.away);
  if (!home || !away) throw new Error(`Game ${game.id}: no team for ${!home ? game.home : game.away}`);
  const { game: result } = simulateGame(home, away, config, { seed: `${season.seed}:${game.id}`, neutralSite: game.neutral });
  const score = result.score;
  return { ...game, score: [score[0], score[1]], winner: score[0] > score[1] ? game.home : game.away };
}

/** Play the next stage and return its games. */
export function playNextStage(season: SeasonState, format: SeasonFormat, teams: Map<string, Team>, config: Config): GameRecord[] {
  const stage = stagesOf(season, format)[season.played];
  if (!stage) throw new Error("The season is over");
  const records = stage.games(season, format).map((game) => play(game, season, teams, config));
  season.records.push(...records);
  season.played += 1;
  return records;
}

export function simulateSeason(season: SeasonState, format: SeasonFormat, teams: Map<string, Team>, config: Config): SeasonState {
  while (!isOver(season, format)) playNextStage(season, format, teams, config);
  return season;
}
