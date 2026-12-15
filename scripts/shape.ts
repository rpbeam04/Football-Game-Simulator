/**
 * Do simulated games have the same shape as real ones? Drives, possessions,
 * margins and game script, measured the same way for both. Every real
 * FBS-vs-FBS game is replayed with that season's ratings.
 *
 * Usage: node scripts/shape.ts 2026
 */
import { fileURLToPath } from "node:url";
import { loadConfig, loadTeams } from "../src/data/load.ts";
import { simulateGame } from "../src/engine/game.ts";
import { drives, realGames, simulatedGame, type Game, type RealGame, type Snap } from "./snaps.ts";

const SIMS_PER_GAME = 40;

const year = process.argv[2] ?? "2026";

function simulatedGames(real: RealGame[]): Game[] {
  const config = loadConfig(Number(year));
  const teams = loadTeams(fileURLToPath(new URL(`../data/teams/fbs-${year}.json`, import.meta.url)));
  const find = (name: string) => teams.find((t) => t.name === name)!;

  return real.flatMap(({ home, away, neutral }, index) =>
    Array.from({ length: SIMS_PER_GAME }, (_, i) => {
      const { game, events } = simulateGame(find(home), find(away), config, { seed: `${index}:${i}`, neutralSite: neutral });
      return simulatedGame(events, game.score);
    }),
  );
}

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const sd = (v: number[]) => {
  const average = mean(v);
  return Math.sqrt(mean(v.map((x) => (x - average) ** 2)));
};
const share = <T>(v: T[], test: (x: T) => boolean) => (100 * v.filter(test).length) / v.length;
function correlation(a: number[], b: number[]) {
  const [ma, mb] = [mean(a), mean(b)];
  return mean(a.map((x, i) => (x - ma) * (b[i] - mb))) / (sd(a) * sd(b));
}

const isPlay = (s: Snap) => s.kind !== "punt" && s.kind !== "fieldGoal";

function measure(games: Game[]): Record<string, number> {
  const all = games.map((g) => ({ ...g, drives: drives(g) }));
  const perTeam = all.flatMap((g) =>
    [0, 1].map((side) => {
      const own = g.drives.filter((d) => d.side === side);
      return { drives: own.length, plays: own.reduce((n, d) => n + d.snaps.filter(isPlay).length, 0), points: g.points[side] };
    }),
  );
  const every = all.flatMap((g) => g.drives);
  const lengths = every.map((d) => d.snaps.length);
  const margins = all.map((g) => g.points[0] - g.points[1]);
  const first = all.map((g) => g.halftime[0] - g.halftime[1]);
  const second = margins.map((m, i) => m - first[i]);
  const ledBy10 = all.filter((_, i) => Math.abs(first[i]) >= 10);

  const out: Record<string, number> = {
    "drives per team: average": mean(perTeam.map((t) => t.drives)),
    "drives per team: sd": sd(perTeam.map((t) => t.drives)),
    "offensive plays per team: average": mean(perTeam.map((t) => t.plays)),
    "offensive plays per team: sd": sd(perTeam.map((t) => t.plays)),
    "snaps per drive: average": mean(lengths),
    "snaps per drive: sd": sd(lengths),
    "drives of 1-3 snaps %": share(lengths, (n) => n <= 3),
    "drives of 10+ snaps %": share(lengths, (n) => n >= 10),
    "start, yards to goal: average": mean(every.map((d) => d.snaps[0].yardsToGoal)),
    "start, yards to goal: sd": sd(every.map((d) => d.snaps[0].yardsToGoal)),
  };
  for (const result of ["touchdown", "fieldGoal", "missedKick", "punt", "turnover", "downs", "safety", "clock"]) {
  out["halves ending on a field goal try %"] = share(
    games,
    (g) => g.snaps.filter((s) => s.period === 2).at(-1)?.kind === "fieldGoal",
  );
    out[`drive ends in ${result} %`] = share(every, (d) => d.result === result);
  }
  Object.assign(out, {
    "points per team: average": mean(perTeam.map((t) => t.points)),
    "points per team: sd": sd(perTeam.map((t) => t.points)),
    "total points: sd": sd(all.map((g) => g.points[0] + g.points[1])),
    "margin: sd": sd(margins),
    "decided by 8 or less %": share(margins, (m) => Math.abs(m) <= 8),
    "decided by 22 or more %": share(margins, (m) => Math.abs(m) >= 22),
    "the two teams' points: correlation": correlation(all.map((g) => g.points[0]), all.map((g) => g.points[1])),
    "halftime margin: sd": sd(first),
    "second-half margin: sd": sd(second),
    "first vs second half margin: correlation": correlation(first, second),
    "10+ halftime leader wins %": share(ledBy10, (g) => Math.sign(g.halftime[0] - g.halftime[1]) === Math.sign(g.points[0] - g.points[1])),
  });

  // game script: what offenses do after halftime, by the score
  const late = all.flatMap((g) => g.drives.flatMap((d) => d.snaps.slice(0, -1).map((s, i) => ({ ...s, next: d.snaps[i + 1] }))))
    .filter((s) => s.period >= 3 && isPlay(s));
  for (const [label, test] of [
    ["ahead 9+", (l: number) => l >= 9],
    ["within 8", (l: number) => Math.abs(l) <= 8],
    ["behind 9+", (l: number) => l <= -9],
  ] as const) {
    const group = late.filter((s) => test(s.lead));
    const gaps = group.filter((s) => s.kind === "run" && s.next.period === s.period).map((s) => s.clock - s.next.clock);
    out[`2nd half ${label}: pass %`] = share(group, (s) => s.kind !== "run");
    out[`2nd half ${label}: seconds used by a run`] = mean(gaps.filter((x) => x > 0 && x <= 60));
  }
  return out;
}

const real = realGames(year);
const truth = measure(real.map((r) => r.game));
const sim = measure(simulatedGames(real));
console.log(`${real.length} real FBS games, each replayed ${SIMS_PER_GAME} times\n`);
console.log("".padEnd(44) + "real".padStart(8) + "sim".padStart(8));
for (const key of Object.keys(truth)) {
  const digits = key.includes("correlation") ? 2 : 1;
  console.log(key.padEnd(44) + truth[key].toFixed(digits).padStart(8) + sim[key].toFixed(digits).padStart(8));
}
