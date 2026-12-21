/**
 * How many game seconds a play uses, drawn from what real plays in the same
 * situation used (snap to next snap, so it includes the wait).
 */
import { quantile } from "./math.js";
import { random } from "./rng.js";
import { situationFor } from "./situation.js";
/** Kneeling drains the play clock. */
export const KNEEL_SECONDS = 40;
function draw(game, table) {
    return Math.round(quantile(table, random(game.rng)));
}
/** A play that stops the clock: an incompletion, kick, change of possession, score or timeout. */
export function stoppageSeconds(game, config, kind) {
    const late = (game.quarter === 2 || game.quarter === 4) && game.clock <= 120;
    return draw(game, config.league.clock.stoppage[late ? "twoMinute" : "usual"][kind]);
}
/** A run, sack or completion with no timeout: the play and the wait for the next snap. */
export function liveSeconds(game, config, completion, firstDown) {
    const situation = situationFor(game, config);
    const table = (firstDown && situation.firstDown) || (completion ? situation.completion : situation.rush);
    const seconds = draw(game, table);
    // A team's own pace only matters when it is in no particular rush already.
    if (seconds <= 20)
        return seconds;
    const faster = config.league.scale.pace * game.teams[game.possession].tendencies.pace;
    return Math.max(Math.round(seconds - faster), 10);
}
