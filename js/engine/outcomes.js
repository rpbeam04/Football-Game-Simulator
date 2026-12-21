import { adjust, quantile } from "./math.js";
import { chance, random } from "./rng.js";
function happens(rng, league, shift, skill) {
    return chance(rng, adjust(league.rates[skill], shift[skill]));
}
/** Pick how big the gain is, then draw the exact yardage from real plays of that size. */
function gainYards(rng, league, shift, play) {
    const size = happens(rng, league, shift, `${play}Explosive`) ? "Explosive"
        : happens(rng, league, shift, `${play}Gain`) ? "Gain"
            : "Short";
    return Math.round(quantile(league.yards[`${play}${size}`], random(rng)));
}
export function runPlay(rng, league, shift) {
    const yards = gainYards(rng, league, shift, "rush");
    return { type: "rush", result: happens(rng, league, shift, "fumble") ? "fumble" : "gain", yards };
}
export function passPlay(rng, league, shift) {
    if (happens(rng, league, shift, "sack")) {
        const yards = Math.round(quantile(league.yards.sack, random(rng)));
        return { type: "sack", result: happens(rng, league, shift, "fumble") ? "fumble" : "gain", yards };
    }
    if (happens(rng, league, shift, "interception"))
        return { type: "pass", result: "interception", yards: 0 };
    if (!happens(rng, league, shift, "completion"))
        return { type: "pass", result: "incomplete", yards: 0 };
    const yards = gainYards(rng, league, shift, "pass");
    return { type: "pass", result: happens(rng, league, shift, "fumble") ? "fumble" : "complete", yards };
}
