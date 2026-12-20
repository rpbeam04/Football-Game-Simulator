/** Reads JSON config from disk (Node only). A web front end would fetch the same files. */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { rulesInForce } from "./rules.ts";
import { SKILLS, type Config, type LeagueId, type Rules, type Team } from "../engine/types.ts";

export type { LeagueId };

const dataDir = new URL("../../data/", import.meta.url);
/** The folder of a league's model files: league-<season>.json, context.json, tuning.json, teams/, seasons/, players/. */
export const leagueDir = (league: LeagueId = "cfb") => (league === "nfl" ? new URL("nfl/", dataDir) : dataDir);

export const DEFAULT_TEAMS = fileURLToPath(new URL("teams/test.json", dataDir));

function readJson(path: string | URL) {
  return JSON.parse(readFileSync(path, "utf-8"));
}

/** Which league a team file is for (college football unless the file says "nfl"). */
export function leagueOf(teamsPath: string = DEFAULT_TEAMS): LeagueId {
  return readJson(teamsPath).league ?? "cfb";
}

/** Which season a team file was built from, so its league data can be loaded with it. */
export function seasonOf(teamsPath: string = DEFAULT_TEAMS): number {
  return readJson(teamsPath).season;
}

export function loadConfig(season: number = seasonOf(), league: LeagueId = "cfb"): Config {
  const dir = leagueDir(league);
  // a season can have its own situation effects (the NFL's older eras); otherwise the shared file applies
  const own = new URL(`context-${season}.json`, dir);
  const config: Config = {
    league: readJson(new URL(`league-${season}.json`, dir)),
    tuning: readJson(new URL("tuning.json", dir)),
    context: readJson(existsSync(own) ? own : new URL("context.json", dir)),
  };
  return league === "nfl" ? { ...config, rules: nflRules(season), availability: readJson(new URL("availability.json", dir)), lateGame: readJson(new URL("lategame.json", dir)) } : config;
}

/** The overtime and try rules in force in an NFL season (data/nfl/rules.json). */
export function nflRules(season: number): { regular: Rules; playoff: Rules } {
  return rulesInForce(readJson(new URL("rules.json", leagueDir("nfl"))).eras, season);
}

export function loadTeams(path: string = DEFAULT_TEAMS): Team[] {
  const teams: Team[] = readJson(path).teams;
  teams.forEach(validateTeam);
  return teams;
}

/** The combined FCS team, whose ratings every FCS opponent plays with. */
export function loadFcsProfile(path: string = DEFAULT_TEAMS): Team {
  const fcs: Team | undefined = readJson(path).fcs;
  if (!fcs) throw new Error(`${path} has no FCS team. Run scripts/build_teams.py again.`);
  validateTeam(fcs);
  return fcs;
}

/** Find a team by id, abbreviation or name (case-insensitive). */
export function findTeam(teams: Team[], query: string): Team {
  const q = query.toLowerCase();
  const exact = teams.find((t) => [t.id, t.abbr, t.name].some((v) => v.toLowerCase() === q));
  if (exact) return exact;
  const partial = teams.filter((t) => t.name.toLowerCase().includes(q));
  if (partial.length === 1) return partial[0];
  const hint = partial.length ? `matches ${partial.map((t) => t.name).join(", ")}` : "matches no team";
  throw new Error(`"${query}" ${hint}. Run "npm run teams" to list them.`);
}

/** Catch hand-editing mistakes early instead of producing NaN games. */
function validateTeam(team: Team): void {
  const groups = {
    tendencies: ["passRate", "pace", "aggression"],
    offense: SKILLS,
    defense: SKILLS,
    specialTeams: ["kicking", "range", "punting"],
    discipline: ["offense", "defense"],
  } as const;
  for (const [group, keys] of Object.entries(groups)) {
    const values = team[group as keyof typeof groups] as unknown as Record<string, unknown> | undefined;
    for (const key of keys) {
      if (!Number.isFinite(values?.[key])) throw new Error(`Team "${team.id}": ${group}.${key} must be a number`);
    }
  }
  if (!Number.isFinite(team.homeField)) throw new Error(`Team "${team.id}": homeField must be a number`);
}
