/** Puts the static files, processed data and power ratings next to the compiled code in dist/. */
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadConfig, loadTeams } from "../src/data/load.ts";
import type { Config } from "../src/engine/types.ts";
import { buildSite } from "./build_site.ts";
import { powerRatings } from "../src/engine/powerRatings.ts";

const RATING_GAMES = 4000; // per team; good to about a quarter of a point
/** Ratings with roster talent included, then from plays alone (python scripts/build_teams.py 2026 --no-talent). */
const TEAM_FILES = ["teams/fbs-2026.json", "teams/fbs-2026-no-talent.json"];

const root = new URL("../", import.meta.url);
const copy = (from: string, to: string) => cpSync(new URL(from, root), new URL(to, root));

mkdirSync(new URL("dist/data/teams/", root), { recursive: true });
mkdirSync(new URL("dist/data/seasons/", root), { recursive: true });
mkdirSync(new URL("dist/data/players/", root), { recursive: true });
copy("src/web/index.html", "dist/football.html");
copy("src/web/style.css", "dist/style.css");
buildSite(); // home page and topic pages
/** Seasons the Season page can play, besides 2026 (python scripts/calibrate.py, build_teams.py and build_season.py for the year). */
const OLDER_SEASONS = [2025, 2024, 2021, 2016, 2011, 2007, 2005];
const files = ["league-2026.json", "tuning.json", "context.json", "teams/fbs-2026.json", "seasons/2026.json", "ranking.json", "kalman.json"];
files.push("players/2026.json");
for (const year of OLDER_SEASONS) {
  files.push(`league-${year}.json`, `teams/fbs-${year}.json`, `seasons/${year}.json`);
  if (existsSync(new URL(`data/players/${year}.json`, root))) files.push(`players/${year}.json`); // 2005 has no player data
}
for (const file of files) copy(`data/${file}`, `dist/data/${file}`);
cpSync(new URL("data/logos/", root), new URL("dist/logos/", root), { recursive: true }); // team logos (python scripts/fetch_logos.py)

// The NFL's files: model data, one team file and season file per era, the strength filter, and logos.
const NFL_SEASONS = [2026, 2025, 2024, 2023, 2018, 2013, 2007, 2002];
mkdirSync(new URL("dist/data/nfl/teams/", root), { recursive: true });
mkdirSync(new URL("dist/data/nfl/seasons/", root), { recursive: true });
const nflFiles = ["tuning.json", "context.json", "rules.json", "kalman.json", "broadcast.json", "availability.json", "lategame.json"];
for (const year of NFL_SEASONS) {
  nflFiles.push(`league-${year}.json`, `teams/nfl-${year}.json`, `seasons/${year}.json`);
  if (existsSync(new URL(`data/nfl/context-${year}.json`, root))) nflFiles.push(`context-${year}.json`); // eras with their own situation effects
  if (existsSync(new URL(`data/nfl/players/${year}.json`, root))) nflFiles.push(`players/${year}.json`);
}
mkdirSync(new URL("dist/data/nfl/players/", root), { recursive: true });
for (const file of nflFiles) copy(`data/nfl/${file}`, `dist/data/nfl/${file}`);
cpSync(new URL("data/nfl/logos/", root), new URL("dist/logos/nfl/", root), { recursive: true }); // python scripts/nfl_fetch.py --logos

// The ratings only change with the engine, the data or the game count, so a matching fingerprint skips the simulation.
const engine = new URL("src/engine/", root);
const engineFiles = readdirSync(engine).sort();

/** Writes a league's power ratings (one list per team file) unless the fingerprint of everything they come from is unchanged. */
function ratings(output: string, dataFiles: string[], teamFiles: string[], config: () => Config): void {
  const inputs = createHash("sha256").update(String(RATING_GAMES));
  for (const file of engineFiles) inputs.update(readFileSync(new URL(file, engine)));
  for (const file of dataFiles) inputs.update(readFileSync(new URL(`data/${file}`, root)));
  const fingerprint = inputs.digest("hex");
  const target = new URL(`dist/data/${output}`, root);
  if (existsSync(target) && JSON.parse(readFileSync(target, "utf-8")).fingerprint === fingerprint) {
    console.log(`${output}: power ratings are current; not simulated again`);
    return;
  }
  const [talent, noTalent] = teamFiles.map((file) => powerRatings(loadTeams(fileURLToPath(new URL(`data/${file}`, root))), config(), RATING_GAMES));
  writeFileSync(target, JSON.stringify({ fingerprint, games: RATING_GAMES, talent, ...(teamFiles.length > 1 ? { noTalent } : {}) }));
}
ratings("ratings-2026.json", ["league-2026.json", "tuning.json", "context.json", ...TEAM_FILES], TEAM_FILES, () => loadConfig(2026));
ratings(
  "nfl/ratings-2026.json",
  ["nfl/league-2026.json", "nfl/tuning.json", "nfl/context.json", "nfl/rules.json", "nfl/teams/nfl-2026.json"],
  ["nfl/teams/nfl-2026.json"],
  () => loadConfig(2026, "nfl"),
);
writeFileSync(new URL("dist/.nojekyll", root), ""); // serve the files as they are
console.log("Built dist/");
