/**
 * Result of a single run or pass, before it is applied to the game. The questions
 * asked here, and their order, match skill_events() in scripts/playdata.py.
 */
import type { Shifts } from "./matchup.ts";
import { adjust, quantile } from "./math.ts";
import { chance, random, type Rng } from "./rng.ts";
import type { League, PlayResult, Skill } from "./types.ts";

export interface Outcome {
  type: "rush" | "pass" | "sack";
  result: PlayResult;
  yards: number;
}

function happens(rng: Rng, league: League, shift: Shifts, skill: Skill): boolean {
  return chance(rng, adjust(league.rates[skill], shift[skill]));
}

/** Pick how big the gain is, then draw the exact yardage from real plays of that size. */
function gainYards(rng: Rng, league: League, shift: Shifts, play: "rush" | "pass"): number {
  const size = happens(rng, league, shift, `${play}Explosive`) ? "Explosive"
    : happens(rng, league, shift, `${play}Gain`) ? "Gain"
    : "Short";
  return Math.round(quantile(league.yards[`${play}${size}`], random(rng)));
}

export function runPlay(rng: Rng, league: League, shift: Shifts): Outcome {
  const yards = gainYards(rng, league, shift, "rush");
  return { type: "rush", result: happens(rng, league, shift, "fumble") ? "fumble" : "gain", yards };
}

export function passPlay(rng: Rng, league: League, shift: Shifts): Outcome {
  if (happens(rng, league, shift, "sack")) {
    const yards = Math.round(quantile(league.yards.sack, random(rng)));
    return { type: "sack", result: happens(rng, league, shift, "fumble") ? "fumble" : "gain", yards };
  }
  if (happens(rng, league, shift, "interception")) return { type: "pass", result: "interception", yards: 0 };
  if (!happens(rng, league, shift, "completion")) return { type: "pass", result: "incomplete", yards: 0 };

  const yards = gainYards(rng, league, shift, "pass");
  return { type: "pass", result: happens(rng, league, shift, "fumble") ? "fumble" : "complete", yards };
}
