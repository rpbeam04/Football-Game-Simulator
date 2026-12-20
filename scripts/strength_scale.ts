/**
 * How many points of average margin one unit of rating shift is worth: simulates an average team
 * (every rating 0) against itself shifted up and down, on a neutral field, and writes the slope into
 * data/kalman.json as pointsPerShift (the season's hidden strength draws are in points).
 * Usage: node scripts/strength_scale.ts [games per shift, default 4000]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { loadConfig, loadTeams } from "../src/data/load.ts";
import { simulateGame } from "../src/engine/game.ts";
import { withStrength } from "../src/engine/strength.ts";

const games = Number(process.argv[2] ?? 4000);
const nfl = process.env.LEAGUE === "nfl"; // LEAGUE=nfl: the NFL files (data/nfl)
const config = nfl ? loadConfig(2024, "nfl") : loadConfig(2026);
const base = loadTeams(new URL(nfl ? "../data/nfl/teams/nfl-2024.json" : "../data/teams/fbs-2026.json", import.meta.url).pathname)[0];
const average = { ...base, offense: { ...base.offense }, defense: { ...base.defense } };
for (const key of Object.keys(average.offense) as (keyof typeof average.offense)[]) {
  average.offense[key] = 0;
  average.defense[key] = 0;
}

const shifts = [-0.3, -0.15, 0.15, 0.3];
const points = shifts.map((shift) => {
  let sum = 0;
  for (let i = 0; i < games; i++) {
    const { game } = simulateGame(withStrength(average, shift), average, config, { seed: `scale:${shift}:${i}`, neutralSite: true });
    sum += game.score[0] - game.score[1];
  }
  return sum / games;
});
// least squares through the origin
const slope = points.reduce((s, y, i) => s + y * shifts[i], 0) / shifts.reduce((s, x) => s + x * x, 0);
console.log(shifts.map((s, i) => `${s}: ${points[i].toFixed(2)}`).join("  "), `-> ${slope.toFixed(2)} points per unit`);

const path = new URL(nfl ? "../data/nfl/kalman.json" : "../data/kalman.json", import.meta.url);
const file = JSON.parse(readFileSync(path, "utf-8"));
file.pointsPerShift = Math.round(slope * 100) / 100;
writeFileSync(path, JSON.stringify(file));
