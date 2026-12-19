import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { boxScore } from "../src/engine/boxScore.ts";
import { simulateGame } from "../src/engine/game.ts";
import { loadConfig, loadTeams } from "../src/data/load.ts";
import { loadPlayers } from "../src/data/season.ts";
import { attributePlays, shortName, starterMayMiss } from "../src/players/attribute.ts";
import { playerBox } from "../src/players/box.ts";
import type { PlayerLine } from "../src/players/types.ts";
import { heismanFinalists } from "../src/season/heisman.ts";
import type { GameRecord } from "../src/season/types.ts";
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

test("the starting quarterback plays nearly every game; backups come in only when he is out or the game is won", () => {
  const starter = [...names.teams.georgia.pass].sort((a, b) => b[3] - a[3])[0][0];
  let games = 0, starterGames = 0;
  for (let i = 0; i < 60; i++) {
    const { events } = simulateGame(home, away, config, { seed: `qb${i}` });
    const actors = attributePlays(events, [sides[0], sides[1]], `qb${i}`);
    const passers = new Set(events.flatMap((e, k) => (e.offense === 0 && actors[k].passer ? [actors[k].passer!.name] : [])));
    games += 1;
    starterGames += passers.has(starter) ? 1 : 0;
    if (!passers.has(starter)) assert.ok(passers.size > 0);
  }
  assert.ok(starterGames / games > 0.85, `starter played ${starterGames} of ${games}`);
  // in a close game he plays every snap unless he is out: a backup never replaces him while the lead is under 21
  for (let i = 0; i < 60; i++) {
    const { events } = simulateGame(home, away, config, { seed: `close${i}` });
    const actors = attributePlays(events, [sides[0], sides[1]], `close${i}`);
    const names0 = new Set(events.flatMap((e, k) => (e.offense === 0 && actors[k].passer ? [actors[k].passer!.name] : [])));
    const closest = Math.max(...events.map((e) => e.score[0] - e.score[1]));
    if (closest < 21 && names0.size > 0) assert.ok(names0.size === 1, "one quarterback all game");
  }
});

test("title games keep their starting quarterbacks", () => {
  assert.equal(starterMayMiss("week-4"), true);
  assert.equal(starterMayMiss("championships"), false);
  assert.equal(starterMayMiss("cfp-final"), false);
  const starter = [...names.teams.georgia.pass].sort((a, b) => b[3] - a[3])[0][0];
  for (let i = 0; i < 200; i++) {
    const { events } = simulateGame(home, away, config, { seed: `final${i}` });
    const kept = attributePlays(events, [sides[0], sides[1]], `final${i}`, false);
    const open = attributePlays(events, [sides[0], sides[1]], `final${i}`, true);
    const closest = Math.max(...events.map((e) => e.score[0] - e.score[1]));
    const passers = new Set(events.flatMap((e, k) => (e.offense === 0 && kept[k].passer ? [kept[k].passer!.name] : [])));
    if (closest < 21 && passers.size) assert.ok(passers.has(starter) && passers.size === 1, "the starter plays the whole close title game");
    assert.equal(kept.length, open.length);
    const carriers = new Set(events.flatMap((e, k) => (e.offense === 0 && kept[k].rusher && kept[k].rusher!.position === "QB" ? [kept[k].rusher!.name] : [])));
    if (closest < 21) assert.ok([...carriers].every((name) => name === starter), "only the quarterback in the game carries the ball");
  }
});

test("the Heisman model favors big production on a winning, highly ranked team", () => {
  const line = (name: string, extra: Partial<PlayerLine>): PlayerLine => ({
    name, position: "QB", jersey: null, completions: 0, attempts: 0, passYards: 0, passTouchdowns: 0, interceptions: 0, carries: 0, rushYards: 0,
    rushTouchdowns: 0, receptions: 0, targets: 0, receivingYards: 0, receivingTouchdowns: 0, tackles: 0, sacks: 0, picks: 0,
    fieldGoalsMade: 0, fieldGoalsAttempted: 0, extraPointsMade: 0, extraPointsAttempted: 0, punts: 0, ...extra,
  });
  const game = (id: string, team: string, other: string, won: boolean, player: PlayerLine): GameRecord => ({
    id, stage: "week-1", home: team, away: other, neutral: false, conference: false, score: won ? [30, 10] : [10, 30], winner: won ? team : other,
    round: 0, players: [{ [player.name]: player }, {}],
  });
  const big = { attempts: 300, passYards: 3600, passTouchdowns: 35, interceptions: 5 };
  const records = [
    game("1", "a", "x", true, line("Ann Ace", big)), game("2", "b", "y", false, line("Bob Back", big)),
    game("3", "c", "z", true, line("Cy Small", { attempts: 300, passYards: 1200, passTouchdowns: 8, interceptions: 12 })),
  ];
  const found = heismanFinalists(records, ["a", "b", "c"], 3);
  assert.deepEqual(found.map((f) => f.player.name), ["Ann Ace", "Bob Back", "Cy Small"]); // the same numbers count for more on the winning, top-ranked team
  assert.ok(found[0].points > found[1].points);
  assert.ok(Math.abs(found.reduce((sum, f) => sum + f.share, 0) - 1) < 1e-9);
  assert.deepEqual(heismanFinalists([{ ...records[0], players: undefined }], ["a"]), []);
});
