/** How far this matchup moves each of the offense's chances away from average. */
import { SKILLS, type GameState, type League, type Side, type Skill } from "./types.ts";

/** Log-odds added to the league rate of each event. */
export type Shifts = Record<Skill, number>;

/** For these, a better offense means the event happens less often. */
const BAD_FOR_OFFENSE: Skill[] = ["sack", "interception", "fumble"];

/** Third and fourth downs and the red zone: where the leverage ratings count. Matches is_leverage() in scripts/fit.py. */
export const isLeverage = (down: number, yardsToGoal: number) => down >= 3 || yardsToGoal <= 20;

export function matchup(game: GameState, offense: Side, league: League): Shifts {
  const defense: Side = offense === 0 ? 1 : 0;
  const off = game.teams[offense].offense;
  const def = game.teams[defense].defense;
  // the home offense gains what the visiting offense loses
  const home = game.neutralSite ? 0 : game.teams[0].homeField * (offense === 0 ? 1 : -1);

  // what the offense and the defense do differently when finishing drives
  const lift = isLeverage(game.down, game.yardsToGoal);
  const extra = (skill: Skill) => (lift ? (game.teams[offense].leverage?.offense[skill] ?? 0) - (game.teams[defense].leverage?.defense[skill] ?? 0) : 0);

  const shifts = {} as Shifts;
  for (const skill of SKILLS) {
    const edge = league.scale[skill] * (off[skill] - def[skill] + extra(skill));
    const direction = BAD_FOR_OFFENSE.includes(skill) ? -1 : 1;
    shifts[skill] = direction * edge + home * league.homeEdge[skill];
  }
  return shifts;
}
