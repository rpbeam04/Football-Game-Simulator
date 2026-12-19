/**
 * Real against simulated play in each situation: by down and distance, by field position, on fourth down, and in the drive
 * results from each starting spot. Two perfectly average teams are simulated; the real games are every FBS game of the years
 * given. Both go through snaps.ts, so the definitions are the same.
 *
 * Usage: node scripts/situations.ts [games to simulate, default 4000] [years, default 2024 2025 2026]
 */
import { table } from "../src/cli/format.ts";
import { loadConfig } from "../src/data/load.ts";
import { simulateGame } from "../src/engine/game.ts";
import { SKILLS, type Ratings, type Team } from "../src/engine/types.ts";
import { drives, realGames, simulatedGame, type Game, type Snap } from "./snaps.ts";

const simulations = Number(process.argv[2] ?? 4000);
const years = process.argv.slice(3).length ? process.argv.slice(3) : ["2024", "2025", "2026"];
const config = loadConfig();

const zero = Object.fromEntries(SKILLS.map((skill) => [skill, 0])) as Ratings;
const average: Team = {
  id: "average", name: "Average", abbr: "AVG", conference: "", color: "", altColor: "",
  tendencies: { passRate: config.league.rates.pass, pace: 0, aggression: 0 },
  offense: zero, defense: zero, specialTeams: { kicking: 0, range: 0, punting: 0 }, discipline: { offense: 0, defense: 0 }, homeField: 1,
};

const real: Game[] = years.flatMap((year) => realGames(year).map((g) => g.game));
const sim: Game[] = Array.from({ length: simulations }, (_, seed) => {
  const { game, events } = simulateGame(average, average, config, { seed, neutralSite: true });
  return simulatedGame(events, [game.score[0], game.score[1]]);
});

console.log(`real games ${real.length}, simulated ${sim.length}`);

const SCRIMMAGE: Snap["kind"][] = ["run", "complete", "incomplete", "interception", "sack"];
const scrimmage = (games: Game[]) => games.flatMap((g) => g.snaps).filter((s) => SCRIMMAGE.includes(s.kind) && s.down >= 1 && s.down <= 4);
const converted = (s: Snap) => s.touchdown || (s.kind !== "interception" && s.kind !== "incomplete" && s.yards >= s.distance);

const DISTANCES = [1, 3, 6, 10, 15, 99];
const ZONES = [5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 99];
const bucket = (value: number, uppers: number[]) => uppers.findIndex((u) => value <= u);
const label = (uppers: number[], i: number) => `${i ? uppers[i - 1] + 1 : 1}-${uppers[i] >= 99 ? "" : uppers[i]}`.replace(/-$/, "+");

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const pct = (x: number) => (Number.isNaN(x) ? "-" : (100 * x).toFixed(1));
const fixed = (x: number, d = 2) => (Number.isNaN(x) ? "-" : x.toFixed(d));
const rate = (snaps: Snap[], test: (s: Snap) => boolean) => mean(snaps.map((s) => Number(test(s))));

/** Real and simulated columns side by side, with the difference. */
function compare(title: string, header: string[], keys: string[], pick: (games: Game[], key: string) => (string | number)[]) {
  const rows = keys.map((key) => {
    const [a, b] = [pick(real, key), pick(sim, key)];
    return [key, ...a.flatMap((value, i) => [value, b[i]])];
  });
  const head = ["", ...header.flatMap((name) => [`${name} real`, "sim"])];
  console.log(`\n${title}\n${table([head, ...rows])}`);
}

// ---- by down and distance

const downDistance = (games: Game[], key: string) => {
  const [down, d] = key.split(" ");
  const all = scrimmage(games);
  const cell = all.filter((s) => s.down === Number(down) && bucket(s.distance, DISTANCES) === DISTANCES.findIndex((_, i) => label(DISTANCES, i) === d));
  return [pct(cell.length / all.length), pct(rate(cell, (s) => s.kind !== "run" && true)), fixed(mean(cell.map((s) => s.yards))), pct(rate(cell, converted)), pct(rate(cell, (s) => s.kind === "interception" || s.fumbleLost))];
};
const dd = [1, 2, 3, 4].flatMap((down) => DISTANCES.map((_, i) => `${down} ${label(DISTANCES, i)}`));
compare("By down and distance: share of plays %, pass rate %, yards per play, conversion %, turnover %",
  ["share", "pass", "yds", "conv", "to"], dd, downDistance);

// ---- by field position

const zone = (games: Game[], key: string) => {
  const all = scrimmage(games);
  const cell = all.filter((s) => bucket(s.yardsToGoal, ZONES) === ZONES.findIndex((_, i) => label(ZONES, i) === key));
  const first = cell.filter((s) => s.down === 1);
  return [pct(cell.length / all.length), pct(rate(cell, (s) => s.kind !== "run")), fixed(mean(cell.map((s) => s.yards))), pct(rate(cell, (s) => s.touchdown)), pct(rate(first, converted)), pct(rate(cell, (s) => s.kind === "interception" || s.fumbleLost))];
};
compare("By yards to goal: share of plays %, pass rate %, yards per play, touchdown %, first-down plays converted %, turnover %",
  ["share", "pass", "yds", "td", "conv1", "to"], ZONES.map((_, i) => label(ZONES, i)), zone);

// ---- fourth down

const fourth = (games: Game[], key: string) => {
  const [z, d] = key.split(" | ");
  const all = games.flatMap((g) => g.snaps).filter((s) => s.down === 4 && s.period <= 3 && (SCRIMMAGE.includes(s.kind) || s.kind === "punt" || s.kind === "fieldGoal"));
  const cell = all.filter((s) => (z === "all" || bucket(s.yardsToGoal, ZONES) === ZONES.findIndex((_, i) => label(ZONES, i) === z)) && (d === "all" || bucket(s.distance, DISTANCES) === DISTANCES.findIndex((_, i) => label(DISTANCES, i) === d)));
  return [cell.length, pct(rate(cell, (s) => SCRIMMAGE.includes(s.kind))), pct(rate(cell, (s) => s.kind === "fieldGoal")), pct(rate(cell, (s) => s.kind === "punt"))];
};
compare("Fourth downs, quarters 1-3: count, go %, field goal %, punt %",
  ["n", "go", "fg", "punt"],
  [
    "all | all",
    ...ZONES.slice(2).map((_, i) => `${label(ZONES, i + 2)} | all`),
    ...[1, 2, 3, 4, 5].map((i) => `all | ${label(DISTANCES, i - 1)}`),
  ],
  fourth);

// ---- kicks

const kicks = (games: Game[], key: string) => {
  const attempts = games.flatMap((g) => g.snaps).filter((s) => s.kind === "fieldGoal" && (key === "all" || bucket(s.yardsToGoal + 17, [29, 39, 49, 59, 99]) === Number(key)));
  return [fixed(attempts.length / games.length / 2, 3), pct(rate(attempts, (s) => s.ends === "fieldGoal"))];
};
compare("Field goals per team game, make %", ["tries", "make"], ["all", "0", "1", "2", "3", "4"], kicks);
const punts = (games: Game[]) => games.flatMap((g) => g.snaps).filter((s) => s.kind === "punt").length / games.length / 2;
console.log(`\nPunts per team game: real ${punts(real).toFixed(2)}, sim ${punts(sim).toFixed(2)}`);

// ---- drives

const driveStart = (games: Game[], key: string) => {
  const list = games.flatMap((g) => drives(g)).filter((d) => key === "all" || bucket(d.snaps[0].yardsToGoal, [20, 40, 60, 80, 100]) === Number(key));
  const share = (result: string) => pct(list.filter((d) => d.result === result).length / list.length);
  const points = mean(list.map((d) => (d.result === "touchdown" ? 7 : d.result === "fieldGoal" ? 3 : 0)));
  return [list.length, share("touchdown"), share("fieldGoal"), share("punt"), share("turnover"), share("downs"), fixed(points)];
};
compare("Drives by starting yards to goal (all, 1-20, 21-40, 41-60, 61-80, 81+): count, TD %, FG %, punt %, turnover %, downs %, points",
  ["n", "td", "fg", "punt", "to", "dn", "pts"], ["all", "0", "1", "2", "3", "4"], driveStart);
