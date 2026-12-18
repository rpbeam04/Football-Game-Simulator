import type { Team } from "../engine/types.ts";
import type { SeasonData } from "./types.ts";

/** Every team that can play, by id: the FBS teams plus each FCS opponent wearing the shared FCS ratings. */
export function teamsById(fbs: Team[], fcsProfile: Team, fcs: SeasonData["fcs"]): Map<string, Team> {
  const teams = new Map(fbs.map((t) => [t.id, t]));
  for (const { id, name } of fcs) teams.set(id, { ...fcsProfile, id, name, abbr: "FCS" });
  return teams;
}
