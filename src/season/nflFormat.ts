/** The NFL season: the real schedule, the NFL tiebreakers, a power ranking from the strength filter and the 14-team playoff. */
import { broadcastPlayoff, broadcastWeek, type BroadcastData } from "./broadcast.ts";
import { powerOrder, type KalmanParams } from "./kalman.ts";
import { fixedSchedule } from "./format.ts";
import { nflPlayoffStages, nflPostseason } from "./nflPostseason.ts";
import { nflStandings } from "./nflStandings.ts";
import type { RankingRule, ScheduledGame, SeasonFormat, SeasonState } from "./types.ts";

/** Teams best first by the filter's belief about their strength; by record when no beliefs are kept. */
export const powerRanking: RankingRule = ({ teams, beliefs, records }) => {
  if (beliefs) return powerOrder(beliefs).filter((t) => teams.includes(t));
  const wins = (team: string) => records.filter((r) => r.winner === team).length;
  return [...teams].sort((a, b) => wins(b) - wins(a));
};

/** With broadcast data, each game also gets its TV window and channel (`src/season/broadcast.ts`). */
export function nflFormat(schedule: ScheduledGame[], strength: KalmanParams, year: number, broadcast?: BroadcastData): SeasonFormat {
  const playoff = nflPostseason(year);
  const stages = nflPlayoffStages(playoff).map((stage) =>
    broadcast ? { ...stage, games: (s: SeasonState, f: SeasonFormat) => broadcastPlayoff(stage.games(s, f), stage.id, s, broadcast) } : stage);
  return {
    schedule: fixedSchedule(schedule), standings: nflStandings, ranking: powerRanking, strength, postseason: stages, playoff,
    ...(broadcast ? { broadcast: (games: ScheduledGame[], week: number, last: boolean, season: SeasonState) => broadcastWeek(games, week, last, season, broadcast) } : {}),
  };
}
