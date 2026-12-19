/**
 * Ready-made season formats. A format is only a set of choices (schedule,
 * standings, ranking, postseason), so a new one can reuse any of the parts.
 */
import { postseasonFormat, postseasonStages } from "./postseason.js";
import { apRanking } from "./rankings.js";
import { naiveStandings } from "./standings.js";
/** A schedule that already exists, such as the real one. */
export const fixedSchedule = (games) => () => games.map((g) => ({ ...g }));
/** The real structure of a season, played from a given schedule and ranked like the AP poll. The postseason defaults to today's 12-team playoff; the year picks which bowls host its semifinals. */
export function realFormat2026(schedule, ranking, strength, postseason = "cfp12", year = 2026) {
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
