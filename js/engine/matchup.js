/** How far this matchup moves each of the offense's chances away from average. */
import { SKILLS } from "./types.js";
/** For these, a better offense means the event happens less often. */
const BAD_FOR_OFFENSE = ["sack", "interception", "fumble"];
/** Third and fourth downs and the red zone: where the leverage ratings count. Matches is_leverage() in scripts/fit.py. */
export const isLeverage = (down, yardsToGoal) => down >= 3 || yardsToGoal <= 20;
export function matchup(game, offense, league) {
    const defense = offense === 0 ? 1 : 0;
    const off = game.teams[offense].offense;
    const def = game.teams[defense].defense;
    // the home offense gains what the visiting offense loses
    const home = game.neutralSite ? 0 : game.teams[0].homeField * (offense === 0 ? 1 : -1);
    // what the offense and the defense do differently when finishing drives
    const lift = isLeverage(game.down, game.yardsToGoal);
    const extra = (skill) => (lift ? (game.teams[offense].leverage?.offense[skill] ?? 0) - (game.teams[defense].leverage?.defense[skill] ?? 0) : 0);
    const shifts = {};
    for (const skill of SKILLS) {
        const edge = league.scale[skill] * (off[skill] - def[skill] + extra(skill));
        const direction = BAD_FOR_OFFENSE.includes(skill) ? -1 : 1;
        shifts[skill] = direction * edge + home * league.homeEdge[skill];
    }
    return shifts;
}
