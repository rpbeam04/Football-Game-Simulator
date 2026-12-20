/** Where the game stands, as coaches see it: the score and the measured clock situation. */
import type { Config, GameState, Situation } from "./types.ts";

// Upper bounds; must match scripts/clock_tables.py
const FIELD_COLUMNS = [20, 40, 60, 75, 100];
const LEAD_COLUMNS = [-17, -9, -4, -1, 0, 3, 8, 16, Infinity];

/** Offense's lead (negative when trailing). */
export function margin(game: GameState): number {
  return game.score[game.possession] - game.score[game.possession === 0 ? 1 : 0];
}

function timeOfGame({ quarter, clock, rules }: GameState): number {
  if (quarter > 4 && rules.overtime.kind === "nfl") quarter = 4; // timed overtime plays like the end of the game
  if (quarter === 1 || quarter > 4) return 0; // college overtime is untimed: play it like the opening quarter
  if (quarter === 2) return clock > 120 ? 1 : clock > 40 ? 2 : 3;
  if (quarter === 3) return 4;
  return clock > 600 ? 5 : clock > 300 ? 6 : clock > 120 ? 7 : 8;
}

/** At the end of the first half field position decides what a team does; elsewhere the score does. */
export function situationFor(game: GameState, config: Config): Situation {
  const time = timeOfGame(game);
  const column =
    time === 2 || time === 3
      ? FIELD_COLUMNS.findIndex((upper) => game.yardsToGoal <= upper)
      : LEAD_COLUMNS.findIndex((upper) => (game.quarter > 4 ? 0 : margin(game)) <= upper);
  return config.league.clock.situations[time][column];
}
