/** Reads a season setup (data/seasons/<year>.json) from disk (Node only). */
import { existsSync, readFileSync } from "node:fs";
import type { PlayerFile } from "../players/types.ts";
import { kalmanParams, type KalmanParams } from "../season/kalman.ts";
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
    returning: file.returning,
    strength: file.strength,
    schedule: file.schedule,
  };
}

/** The strength filter's fitted settings (data/kalman.json). drawScale is how wide the hidden strength draws are. */
export function loadKalmanParams(): KalmanParams {
  return kalmanParams(JSON.parse(readFileSync(new URL("../../data/kalman.json", import.meta.url), "utf-8")));
}

/** The year's player names (data/players/<year>.json), or nothing when that year has none. */
export function loadPlayers(year: number): PlayerFile | undefined {
  const path = new URL(`../../data/players/${year}.json`, import.meta.url);
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf-8")) : undefined;
}

/** The fitted AP poll model (data/ranking.json). */
export function loadRankingParams(): ApParams {
  return JSON.parse(readFileSync(new URL("../../data/ranking.json", import.meta.url), "utf-8"));
}
