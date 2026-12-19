/** Reads a season setup (data/seasons/<year>.json) from disk (Node only). */
import { readFileSync } from "node:fs";
import type { ApParams } from "../season/rankings.ts";
import type { SeasonData } from "../season/types.ts";

export function loadSeasonData(year: number): SeasonData {
  const file = JSON.parse(readFileSync(new URL(`../../data/seasons/${year}.json`, import.meta.url), "utf-8"));
  return {
    season: file.season,
    alignment: { conferences: file.conferences, independents: file.independents },
    fcs: file.fcs,
    talent: file.talent,
    lastFinal: file.lastFinal,
    schedule: file.schedule,
  };
}

/** The fitted AP poll model (data/ranking.json). */
export function loadRankingParams(): ApParams {
  return JSON.parse(readFileSync(new URL("../../data/ranking.json", import.meta.url), "utf-8"));
}
