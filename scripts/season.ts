/**
 * Replays every FBS-vs-FBS game of a season many times and compares the sim with
 * what really happened: the spread of each team stat from game to game, and the
 * spread of season records. Ratings come from that same season.
 *
 * Usage: node scripts/season.ts 2026 [simulations per game, default 200]
 */
import { fileURLToPath } from "node:url";
import { table } from "../src/cli/format.ts";
import { loadConfig, loadTeams } from "../src/data/load.ts";
import { simulateGame } from "../src/engine/game.ts";
import { drives, realGames, simulatedGame, type Game, type Snap } from "./snaps.ts";

const MIN_GAMES = 8;

const year = Number(process.argv[2] ?? 2026);
const seasons = Number(process.argv[3] ?? 200);
if (!Number.isInteger(seasons) || seasons < 1) throw new Error("Simulations per game must be a positive whole number");

/** One team's box score for one game. Ratios are left out when nothing was attempted. */
function teamStats(game: Game, side: 0 | 1): Record<string, number> {
  const snaps = game.snaps.filter((s) => s.side === side);
  const of = (...kinds: Snap["kind"][]) => snaps.filter((s) => kinds.includes(s.kind));
  const yards = (list: Snap[]) => list.reduce((sum, s) => sum + s.yards, 0);

  const runs = of("run");
  const completions = of("complete");
  const attempts = of("complete", "incomplete", "interception");
  const sacks = of("sack");
  const plays = runs.length + attempts.length + sacks.length;
  const fieldGoals = of("fieldGoal");
  const fumblesLost = snaps.filter((s) => s.fumbleLost).length;
  const interceptions = of("interception").length;
  const converted = (s: Snap) => !s.fumbleLost && s.kind !== "interception" && (s.touchdown || s.yards >= s.distance);
  const scrimmage = of("run", "complete", "incomplete", "interception", "sack");
  const third = scrimmage.filter((s) => s.down === 3);
  const percent = (part: number, whole: number) => (whole ? (100 * part) / whole : NaN);

  return {
    "Points": game.points[side],
    "Total yards": yards(runs) + yards(completions) + yards(sacks),
    "Offensive plays": plays,
    "Yards per play": (yards(runs) + yards(completions) + yards(sacks)) / plays,
    "Drives": drives(game).filter((d) => d.side === side).length,
    "Pass rate %": percent(attempts.length + sacks.length, plays),
    "Rush attempts": runs.length,
    "Rush yards": yards(runs),
    "Yards per rush": yards(runs) / runs.length,
    "Runs of 12+ yards": runs.filter((s) => s.yards >= 12).length,
    "Pass attempts": attempts.length,
    "Completions": completions.length,
    "Completion %": percent(completions.length, attempts.length),
    "Pass yards": yards(completions),
    "Yards per attempt": yards(completions) / attempts.length,
    "Catches of 20+ yards": completions.filter((s) => s.yards >= 20).length,
    "Sacks taken": sacks.length,
    "Turnovers": interceptions + fumblesLost,
    "Interceptions": interceptions,
    "Fumbles lost": fumblesLost,
    "First downs": scrimmage.filter(converted).length,
    "3rd down %": percent(third.filter(converted).length, third.length),
    "4th down tries": scrimmage.filter((s) => s.down === 4).length,
    "Penalties": game.penalties.filter((p) => p.side === side).length,
    "Penalty yards": game.penalties.filter((p) => p.side === side).reduce((sum, p) => sum + p.yards, 0),
    "Punts": of("punt").length,
    "Field goals made": fieldGoals.filter((s) => s.ends === "fieldGoal").length,
    "Field goals tried": fieldGoals.length,
  };
}

function gameStats(game: Game): Record<string, number> {
  const [home, away] = game.points;
  return {
    "Total points (game)": home + away,
    "Home margin (game)": home - away,
    "Winning margin (game)": Math.abs(home - away),
  };
}

/** Running count, mean and spread, so millions of values need no storage. */
class Tally {
  n = 0;
  sum = 0;
  squares = 0;
  add(value: number) {
    if (!Number.isFinite(value)) return;
    this.n += 1;
    this.sum += value;
    this.squares += value * value;
  }
  get mean() {
    return this.sum / this.n;
  }
  get sd() {
    return Math.sqrt(Math.max(this.squares / this.n - this.mean ** 2, 0));
  }
}

function record(tallies: Map<string, Tally>, game: Game): void {
  for (const stats of [teamStats(game, 0), teamStats(game, 1), gameStats(game)]) {
    for (const [name, value] of Object.entries(stats)) {
      if (!tallies.has(name)) tallies.set(name, new Tally());
      tallies.get(name)!.add(value);
    }
  }
}

const config = loadConfig(year);
const teams = new Map(
  loadTeams(fileURLToPath(new URL(`../data/teams/fbs-${year}.json`, import.meta.url))).map((t) => [t.name, t]),
);
const schedule = realGames(year).filter((g) => teams.has(g.home) && teams.has(g.away));

const real = new Map<string, Tally>();
const sim = new Map<string, Tally>();
/** simulatedWins[s] = wins by team in simulated season s */
const simulatedWins = Array.from({ length: seasons }, () => new Map<string, number>());
const realWins = new Map<string, number>();
const played = new Map<string, number>();
const addWin = (wins: Map<string, number>, name: string) => wins.set(name, (wins.get(name) ?? 0) + 1);

schedule.forEach(({ home, away, neutral, game }, index) => {
  record(real, game);
  addWin(played, home);
  addWin(played, away);
  addWin(realWins, game.points[0] > game.points[1] ? home : away);

  for (let season = 0; season < seasons; season++) {
    const result = simulateGame(teams.get(home)!, teams.get(away)!, config, {
      seed: `${season}:${index}`,
      neutralSite: neutral,
    });
    record(sim, simulatedGame(result.events, result.game.score));
    addWin(simulatedWins[season], result.game.score[0] > result.game.score[1] ? home : away);
  }
});

console.log(`\n${year}: ${schedule.length} FBS-vs-FBS games, each simulated ${seasons} times`);
console.log("Team stats are per team per game. sd = one standard deviation (sigma) from game to game.\n");

const number = (v: number) => (Math.abs(v) < 0.005 ? 0 : v).toFixed(Math.abs(v) < 10 ? 2 : 1);
const range = (t: Tally, k: number) => `${number(t.mean - k * t.sd)} to ${number(t.mean + k * t.sd)}`;
const rows: string[][] = [["Metric", "", "mean", "sd", "-1 to +1 sigma", "-2 to +2 sigma"]];
for (const [name, truth] of real) {
  const model = sim.get(name)!;
  rows.push([name, "real", number(truth.mean), number(truth.sd), range(truth, 1), range(truth, 2)]);
  rows.push(["", "sim", number(model.mean), number(model.sd), range(model, 1), range(model, 2)]);
}
console.log(table(rows));

// Season records
const names = [...played.keys()].filter((n) => played.get(n)! >= MIN_GAMES);
type Records = { wins: number; games: number }[];
const records = (wins: Map<string, number>): Records => names.map((n) => ({ wins: wins.get(n) ?? 0, games: played.get(n)! }));
const counts: [string, (r: Records) => number][] = [
  ["Unbeaten teams", (r) => r.filter((t) => t.wins === t.games).length],
  ["Teams with 1 loss", (r) => r.filter((t) => t.games - t.wins === 1).length],
  ["Teams winning 75% or more", (r) => r.filter((t) => t.wins / t.games >= 0.75).length],
  ["Teams winning 40-60%", (r) => r.filter((t) => t.wins / t.games >= 0.4 && t.wins / t.games <= 0.6).length],
  ["Teams winning 25% or less", (r) => r.filter((t) => t.wins / t.games <= 0.25).length],
  ["Winless teams", (r) => r.filter((t) => t.wins === 0).length],
];

console.log(`\nSeason records: ${names.length} teams with ${MIN_GAMES}+ of these games\n`);
const recordRows: (string | number)[][] = [["Teams per season", "real", "sim mean", "sd", "-1 to +1 sigma", "-2 to +2 sigma"]];
for (const [label, count] of counts) {
  const tally = new Tally();
  simulatedWins.forEach((wins) => tally.add(count(records(wins))));
  recordRows.push([label, count(records(realWins)), tally.mean.toFixed(1), tally.sd.toFixed(1), range(tally, 1), range(tally, 2)]);
}
console.log(table(recordRows));

// Where does each team's real win total fall among its simulated ones?
const positions = names.map((n) => {
  const actual = realWins.get(n) ?? 0;
  const outcomes = simulatedWins.map((s) => s.get(n) ?? 0);
  return (outcomes.filter((w) => w < actual).length + 0.5 * outcomes.filter((w) => w === actual).length) / seasons;
});
const share = (test: (p: number) => boolean) => `${Math.round((100 * positions.filter(test).length) / positions.length)}%`;
console.log(`\nReal win total inside the team's middle 80% of simulated seasons: ${share((p) => p >= 0.1 && p <= 0.9)} (80% if ideal)`);
console.log(`Below it: ${share((p) => p < 0.1)}   above it: ${share((p) => p > 0.9)}   (10% each if ideal)`);
