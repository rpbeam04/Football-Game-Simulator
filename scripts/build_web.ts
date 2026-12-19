/** Puts the static files, processed data and power ratings next to the compiled code in dist/. */
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadConfig, loadTeams } from "../src/data/load.ts";
import { powerRatings } from "../src/engine/powerRatings.ts";

const RATING_GAMES = 4000; // per team; good to about a quarter of a point
/** Ratings with roster talent included, then from plays alone (python scripts/build_teams.py 2026 --no-talent). */
const TEAM_FILES = ["teams/fbs-2026.json", "teams/fbs-2026-no-talent.json"];

const root = new URL("../", import.meta.url);
const copy = (from: string, to: string) => cpSync(new URL(from, root), new URL(to, root));

mkdirSync(new URL("dist/data/teams/", root), { recursive: true });
mkdirSync(new URL("dist/data/seasons/", root), { recursive: true });
mkdirSync(new URL("dist/data/players/", root), { recursive: true });
copy("src/web/index.html", "dist/index.html");
copy("src/web/style.css", "dist/style.css");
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

// The ratings only change with the engine, the data or the game count, so a matching fingerprint skips the simulation.
const inputs = createHash("sha256").update(String(RATING_GAMES));
const engine = new URL("src/engine/", root);
for (const file of readdirSync(engine).sort()) inputs.update(readFileSync(new URL(file, engine)));
for (const file of ["league-2026.json", "tuning.json", "context.json", ...TEAM_FILES]) inputs.update(readFileSync(new URL(`data/${file}`, root)));
const fingerprint = inputs.digest("hex");

const ratingsFile = new URL("dist/data/ratings-2026.json", root);
const current = existsSync(ratingsFile) && JSON.parse(readFileSync(ratingsFile, "utf-8")).fingerprint === fingerprint;
if (current) {
  console.log("Power ratings are current; not simulated again");
} else {
  const config = loadConfig(2026);
  const [talent, noTalent] = TEAM_FILES.map((file) =>
    powerRatings(loadTeams(fileURLToPath(new URL(`data/${file}`, root))), config, RATING_GAMES),
  );
  writeFileSync(ratingsFile, JSON.stringify({ fingerprint, games: RATING_GAMES, talent, noTalent }));
}
writeFileSync(new URL("dist/.nojekyll", root), ""); // serve the files as they are
console.log("Built dist/");
