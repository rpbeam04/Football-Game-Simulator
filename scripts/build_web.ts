/** Puts the static files, processed data and power ratings next to the compiled code in dist/. */
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadConfig, loadTeams } from "../src/data/load.ts";
import { powerRatings } from "../src/engine/powerRatings.ts";

const RATING_GAMES = 4000; // per team; good to about a quarter of a point

const root = new URL("../", import.meta.url);
const copy = (from: string, to: string) => cpSync(new URL(from, root), new URL(to, root));

mkdirSync(new URL("dist/data/teams/", root), { recursive: true });
copy("src/web/index.html", "dist/index.html");
copy("src/web/style.css", "dist/style.css");
for (const file of ["league-2026.json", "tuning.json", "teams/fbs-2026.json"]) copy(`data/${file}`, `dist/data/${file}`);

// The ratings only change with the engine, the data or the game count, so a matching fingerprint skips the simulation.
const inputs = createHash("sha256").update(String(RATING_GAMES));
const engine = new URL("src/engine/", root);
for (const file of readdirSync(engine).sort()) inputs.update(readFileSync(new URL(file, engine)));
for (const file of ["league-2026.json", "tuning.json", "teams/fbs-2026.json"]) inputs.update(readFileSync(new URL(`data/${file}`, root)));
const fingerprint = inputs.digest("hex");

const ratingsFile = new URL("dist/data/ratings-2026.json", root);
const current = existsSync(ratingsFile) && JSON.parse(readFileSync(ratingsFile, "utf-8")).fingerprint === fingerprint;
if (current) {
  console.log("Power ratings are current; not simulated again");
} else {
  const teams = loadTeams(fileURLToPath(new URL("data/teams/fbs-2026.json", root)));
  const ratings = powerRatings(teams, loadConfig(2026), RATING_GAMES);
  writeFileSync(ratingsFile, JSON.stringify({ fingerprint, games: RATING_GAMES, ratings }));
}
writeFileSync(new URL("dist/.nojekyll", root), ""); // serve the files as they are
console.log("Built dist/");
