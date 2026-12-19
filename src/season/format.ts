/**
 * Ready-made season formats. A format is only a set of choices (schedule,
 * standings, ranking, postseason), so a new one can reuse any of the parts.
 */
import { conferenceChampionships, playoffStages, type PlayoffBowls } from "./postseason.ts";
import type { KalmanParams } from "./kalman.ts";
import { apRanking, type ApParams } from "./rankings.ts";
import { naiveStandings } from "./standings.ts";
import type { ScheduleSource, ScheduledGame, SeasonFormat } from "./types.ts";

/** A schedule that already exists, such as the real one. */
export const fixedSchedule = (games: ScheduledGame[]): ScheduleSource => () => games.map((g) => ({ ...g }));

/** 2026-27: quarterfinals in four bowls, semifinals in two. Which bowl gets which seed is a placeholder. */
export const BOWLS_2026: PlayoffBowls = {
  quarterfinals: ["Fiesta Bowl", "Cotton Bowl", "Peach Bowl", "Rose Bowl"],
  semifinals: ["Orange Bowl", "Sugar Bowl"],
  final: "National Championship",
};

/** The real 2026 structure, played from a given schedule and ranked like the AP poll. */
export function realFormat2026(schedule: ScheduledGame[], ranking: ApParams, strength?: KalmanParams): SeasonFormat {
  return {
    schedule: fixedSchedule(schedule),
    standings: naiveStandings,
    ranking: apRanking(ranking),
    strength,
    postseason: [conferenceChampionships, ...playoffStages(BOWLS_2026)],
  };
}
