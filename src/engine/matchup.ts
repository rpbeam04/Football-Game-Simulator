/** How far this matchup moves each of the offense's chances away from average. */
import { SKILLS, type GameState, type League, type Side, type Skill } from "./types.ts";

/** Log-odds added to the league rate of each event. */
export type Shifts = Record<Skill, number>;

/** For these, a better offense means the event happens less often. */
const BAD_FOR_OFFENSE: Skill[] = ["sack", "interception", "fumble"];

export function matchup(game: GameState, offense: Side, league: League): Shifts {
  const defense: Side = offense === 0 ? 1 : 0;
  const off = game.teams[offense].offense;
  const def = game.teams[defense].defense;
  // the home offense gains what the visiting offense loses
  const home = game.neutralSite ? 0 : game.teams[0].homeField * (offense === 0 ? 1 : -1);

  const shifts = {} as Shifts;
  for (const skill of SKILLS) {
    const edge = league.scale[skill] * (off[skill] - def[skill]);
    const direction = BAD_FOR_OFFENSE.includes(skill) ? -1 : 1;
    shifts[skill] = direction * edge + home * league.homeEdge[skill];
  }
  return shifts;
}
