/**
 * Ready-made season formats. A format is only a set of choices (schedule,
 * standings, ranking, postseason), so a new one can reuse any of the parts.
 */
import { postseasonFormat, postseasonStages, type PostseasonKey } from "./postseason.ts";
import type { KalmanParams } from "./kalman.ts";
import { apRanking, type ApParams } from "./rankings.ts";
import { naiveStandings } from "./standings.ts";
import type { ScheduleSource, ScheduledGame, SeasonFormat } from "./types.ts";

/** A schedule that already exists, such as the real one. */
export const fixedSchedule = (games: ScheduledGame[]): ScheduleSource => () => games.map((g) => ({ ...g }));

/** The real structure of a season, played from a given schedule and ranked like the AP poll. The postseason defaults to today's 12-team playoff; the year picks which bowls host its semifinals. */
export function realFormat2026(schedule: ScheduledGame[], ranking: ApParams, strength?: KalmanParams, postseason: PostseasonKey = "cfp12", year = 2026): SeasonFormat {
  const playoff = postseasonFormat(postseason, year);
  return {
    schedule: fixedSchedule(schedule),
    standings: naiveStandings,
    ranking: apRanking(ranking),
    strength,
    postseason: postseasonStages(playoff),
    playoff,
  };
}
