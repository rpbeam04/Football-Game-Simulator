/** Reads a season setup (data/seasons/<year>.json) from disk (Node only). */
import { readFileSync } from "node:fs";
import type { Team } from "../engine/types.ts";
import type { Alignment, ScheduledGame } from "../season/types.ts";

export interface SeasonData {
  season: number;
  alignment: Alignment;
  /** FCS opponents on the schedule, by real name */
  fcs: { id: string; name: string }[];
  schedule: ScheduledGame[];
}

export function loadSeasonData(year: number): SeasonData {
  const file = JSON.parse(readFileSync(new URL(`../../data/seasons/${year}.json`, import.meta.url), "utf-8"));
  return {
    season: file.season,
    alignment: { conferences: file.conferences, independents: file.independents },
    fcs: file.fcs,
    schedule: file.schedule,
  };
}

/** Every team that can play, by id: the FBS teams plus each FCS opponent wearing the shared FCS ratings. */
export function teamsById(fbs: Team[], fcsProfile: Team, fcs: SeasonData["fcs"]): Map<string, Team> {
  const teams = new Map(fbs.map((t) => [t.id, t]));
  for (const { id, name } of fcs) teams.set(id, { ...fcsProfile, id, name, abbr: "FCS" });
  return teams;
}
