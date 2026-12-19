import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { boxScore } from "../src/engine/boxScore.ts";
import { simulateGame } from "../src/engine/game.ts";
import { loadConfig, loadTeams } from "../src/data/load.ts";
import { loadPlayers } from "../src/data/season.ts";
import { attributePlays, shortName } from "../src/players/attribute.ts";
import { playerBox } from "../src/players/box.ts";
import { describePlay } from "../src/text/describe.ts";

const path = fileURLToPath(new URL("../data/teams/fbs-2026.json", import.meta.url));
const teams = loadTeams(path);
const config = loadConfig(2026);
const names = loadPlayers(2026)!;
const [home, away] = [teams.find((t) => t.id === "georgia")!, teams.find((t) => t.id === "texas")!];
const sides = [names.teams[home.id], names.teams[away.id]] as const;

test("names never change a game: the same seed gives the same score and the same names", () => {
  const { game, events } = simulateGame(home, away, config, { seed: "p1" });
  const again = simulateGame(home, away, config, { seed: "p1" });
  assert.deepEqual(again.game.score, game.score);
  assert.deepEqual(attributePlays(events, [sides[0], sides[1]], "p1"), attributePlays(again.events, [sides[0], sides[1]], "p1"));
  assert.notDeepEqual(attributePlays(events, [sides[0], sides[1]], "p1"), attributePlays(events, [sides[0], sides[1]], "other"));
});

test("player lines add up to the team box score", () => {
  for (const seed of ["a", "b", "c"]) {
    const { events } = simulateGame(home, away, config, { seed });
    const team = boxScore(events);
    const lines = playerBox(events, attributePlays(events, [sides[0], sides[1]], seed));
    for (const side of [0, 1] as const) {
      const sum = (pick: (p: (typeof lines)[0][string]) => number) => Object.values(lines[side]).reduce((s, p) => s + pick(p), 0);
      assert.equal(sum((p) => p.attempts), team[side].passAttempts);
      assert.equal(sum((p) => p.completions), team[side].completions);
      assert.equal(sum((p) => p.passYards), team[side].passYards);
      assert.equal(sum((p) => p.receivingYards), team[side].passYards);
      assert.equal(sum((p) => p.fieldGoalsMade), team[side].fieldGoalsMade);
      assert.equal(Object.values(lines[1 - side]).reduce((s, p) => s + p.sacks, 0), team[side].sacks);
    }
  }
});

test("a side with no player data keeps the team wording", () => {
  const { events } = simulateGame(home, away, config, { seed: "p2" });
  const actors = attributePlays(events, [undefined, undefined], "p2");
  assert.ok(actors.every((a) => Object.values(a).every((v) => v === undefined)));
  const rush = events.find((e) => e.type === "rush")!;
  assert.match(describePlay(rush, [home, away], actors[events.indexOf(rush)]), new RegExp(`^${(rush.offense === 0 ? home : away).name} rush`));
});

test("short names", () => {
  assert.equal(shortName("Gunner Stockton"), "G. Stockton");
  assert.equal(shortName("Dwight Phillips Jr."), "D. Phillips Jr.");
});
