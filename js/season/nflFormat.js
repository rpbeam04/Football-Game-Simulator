/** The NFL season: the real schedule, the NFL tiebreakers, a power ranking from the strength filter and the 14-team playoff. */
import { broadcastPlayoff, broadcastWeek } from "./broadcast.js";
import { powerOrder } from "./kalman.js";
import { fixedSchedule } from "./format.js";
import { nflPlayoffStages, nflPostseason } from "./nflPostseason.js";
import { nflStandings } from "./nflStandings.js";
/** Teams best first by the filter's belief about their strength; by record when no beliefs are kept. */
export const powerRanking = ({ teams, beliefs, records }) => {
    if (beliefs)
        return powerOrder(beliefs).filter((t) => teams.includes(t));
    const wins = (team) => records.filter((r) => r.winner === team).length;
    return [...teams].sort((a, b) => wins(b) - wins(a));
};
/** With broadcast data, each game also gets its TV window and channel (`src/season/broadcast.ts`). */
export function nflFormat(schedule, strength, year, broadcast) {
    const playoff = nflPostseason(year);
    const stages = nflPlayoffStages(playoff).map((stage) => broadcast ? { ...stage, games: (s, f) => broadcastPlayoff(stage.games(s, f), stage.id, s, broadcast) } : stage);
    return {
        schedule: fixedSchedule(schedule), standings: nflStandings, ranking: powerRanking, strength, postseason: stages, playoff,
        ...(broadcast ? { broadcast: (games, week, last, season) => broadcastWeek(games, week, last, season, broadcast) } : {}),
    };
}
