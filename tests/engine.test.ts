import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { findTeam, loadConfig, loadTeams } from "../src/data/load.ts";
import { boxScore } from "../src/engine/boxScore.ts";
import { createGame, simulateGame, stepGame } from "../src/engine/game.ts";
import { callPlay } from "../src/engine/playcall.ts";
import { simulateSeries } from "../src/engine/series.ts";
import { SKILLS } from "../src/engine/types.ts";

const config = loadConfig();
const teams = loadTeams();
const get = (id: string) => findTeam(teams, id);

test("the same seed replays the same game, a different seed does not", () => {
  const play = (seed: number) => simulateGame(get("forge"), get("skyline"), config, { seed }).events;
  assert.deepEqual(play(42), play(42));
  assert.notDeepEqual(play(42), play(43));
});

test("a saved game resumes exactly where it left off", () => {
  const live = createGame(get("forge"), get("skyline"), { seed: 5 });
  for (let i = 0; i < 60; i++) stepGame(live, config);
  const restored = JSON.parse(JSON.stringify(live));
  while (live.phase !== "final") assert.deepEqual(stepGame(restored, config), stepGame(live, config));
});

test("every game ends legally", () => {
  let overtime = 0;
  for (let seed = 0; seed < 3000; seed++) {
    const home = teams[seed % teams.length];
    const away = teams[(seed * 7 + 1) % teams.length];
    const game = createGame(home, away, { seed });
    const events = [];
    while (game.phase !== "final") {
      events.push(...stepGame(game, config));
      assert.ok(events.length < 600, `seed ${seed} did not finish`);
      assert.ok(game.clock >= 0, `seed ${seed}: negative clock`);
      assert.ok(game.yardsToGoal >= 1 && game.yardsToGoal <= 99, `seed ${seed}: ball at ${game.yardsToGoal}`);
      assert.ok(game.down >= 1 && game.down <= 4 && game.distance >= 1, `seed ${seed}: bad down and distance`);
    }
    assert.notEqual(game.score[0], game.score[1], `seed ${seed} ended tied`);
    const stats = boxScore(events);
    for (const side of [0, 1] as const) {
      assert.equal(stats[side].points, game.score[side]);
      assert.equal(stats[side].byQuarter.reduce((a, b) => a + b, 0), game.score[side]);
    }
    if (game.quarter > 4) overtime += 1;
    else assert.equal(stats[0].possessionSeconds + stats[1].possessionSeconds, 3600);
  }
  assert.ok(overtime > 0, "expected some overtime games");
});

test("talent gaps show up in results", () => {
  const winRate = (a: string, b: string) =>
    simulateSeries(get(a), get(b), config, 400, { neutralSite: true }).wins[0] / 400;
  assert.ok(winRate("ironclad", "tumbleweed") > 0.98);
  assert.ok(winRate("ironclad", "midland") > 0.9);
  const even = winRate("midland", "midland");
  assert.ok(even > 0.42 && even < 0.58, `even matchup was ${even}`);
});

test("styles show up in play selection", () => {
  const { average } = simulateSeries(get("skyline"), get("service"), config, 200);
  assert.ok(average[0].passAttempts > average[0].rushAttempts);
  assert.ok(average[1].rushAttempts > 3 * average[1].passAttempts);
});

test("the rating fitter and the engine use the same skills", () => {
  const source = readFileSync(new URL("../scripts/fit.py", import.meta.url), "utf-8");
  const list = source.match(/^SKILLS = (\[.*\])$/m)![1];
  assert.deepEqual(JSON.parse(list), [...SKILLS]);
});

test("unknown team names are rejected", () => {
  assert.throws(() => findTeam(teams, "nobody"), /matches no team/);
});

test("each team gets at most three timeouts a half and the clock only runs down", () => {
  const config = loadConfig(2026);
  const [home, away] = loadTeams();
  for (let seed = 0; seed < 500; seed++) {
    const { events } = simulateGame(home, away, config, { seed });
    const used = new Map<string, number>();
    let previous = events[0];
    for (const e of events) {
      if (e.timeout !== null) {
        const key = `${e.timeout}-${e.quarter <= 2 ? 1 : 2}`;
        used.set(key, (used.get(key) ?? 0) + 1);
      }
      if (e.quarter === previous.quarter && e.quarter <= 4) assert.ok(e.clock <= previous.clock);
      previous = e;
    }
    for (const count of used.values()) assert.ok(count <= 3);
  }
});

test("penalties move the ball correctly and replay the down", () => {
  const config = loadConfig(2026);
  const [home, away] = loadTeams();
  let seen = 0;
  for (let seed = 0; seed < 300; seed++) {
    const { events } = simulateGame(home, away, config, { seed });
    for (let i = 0; i + 1 < events.length; i++) {
      const e = events[i];
      const next = events[i + 1];
      if (e.type !== "penalty" || next.type === "periodEnd" || next.offense !== e.offense) continue;
      seen++;
      assert.equal(next.yardsToGoal, e.yardsToGoal - e.yards);
      assert.ok(next.yardsToGoal > 0 && next.yardsToGoal < 100);
      assert.equal(next.down, e.firstDown ? 1 : e.down);
      if (!e.firstDown) assert.equal(next.distance, e.distance - e.yards);
    }
  }
  assert.ok(seen > 500);
});

test("a foul added to a play moves the ball from where the play ended", () => {
  const config = loadConfig(2026);
  const [home, away] = loadTeams();
  let seen = 0;
  for (let seed = 0; seed < 600; seed++) {
    const { events } = simulateGame(home, away, config, { seed });
    for (let i = 0; i + 1 < events.length; i++) {
      const e = events[i];
      const next = events[i + 1];
      if (!e.penalty || e.type === "penalty" || next.type === "periodEnd" || next.offense !== e.offense) continue;
      seen++;
      const offensive = e.penalty.on === e.offense;
      assert.equal(next.yardsToGoal, e.yardsToGoal - e.yards + (offensive ? 1 : -1) * e.penalty.yards);
      if (!offensive) assert.equal(next.down, 1);
    }
  }
  assert.ok(seen > 200);
});

test("a longer kicking range means longer field goal tries and fewer punts", () => {
  const config = loadConfig(2026);
  const [home, away] = loadTeams();
  const play = (range: number) => {
    const team = { ...home, specialTeams: { ...home.specialTeams, range } };
    let tries = 0, long = 0, punts = 0;
    for (let seed = 0; seed < 400; seed++) {
      for (const e of simulateGame(team, away, config, { seed }).events) {
        if (e.offense !== 0) continue;
        if (e.type === "punt") punts++;
        if (e.type === "fieldGoal") {
          tries++;
          if (e.yards >= 50) long++;
        }
      }
    }
    return { longShare: long / tries, punts };
  };
  const [short, strong] = [play(-4), play(4)];
  assert.ok(strong.longShare > 1.5 * short.longShare);
  assert.ok(strong.punts < short.punts);
});

test("no timeout is called on the last play of a half", () => {
  const config = loadConfig(2026);
  const [home, away] = loadTeams();
  for (let seed = 0; seed < 300; seed++) {
    for (const e of simulateGame(home, away, config, { seed }).events) {
      if (e.timeout !== null) assert.ok(e.seconds < e.clock, `seed ${seed}: timeout with no time left`);
    }
  }
});

test("field position is measured where each drive starts", () => {
  const snap = (type: string, offense: number, yardsToGoal: number, quarter = 1) =>
    ({ type, offense, yardsToGoal, quarter, score: [0, 0], penalty: null, result: "gain", yards: 0, seconds: 0, touchdown: null });
  const events = [
    snap("kickoff", 0, 65),
    snap("rush", 0, 75), // starts at own 25
    snap("punt", 0, 70),
    snap("rush", 1, 60), // starts at own 40
    snap("kickoff", 0, 65),
    snap("rush", 0, 65), // starts at own 35
    snap("rush", 0, 25, 5), // overtime: own 75
    snap("rush", 0, 25, 6), // the same team again, a new period
  ] as unknown as Parameters<typeof boxScore>[0];
  const [first, second] = boxScore(events);
  assert.deepEqual([first.drives, first.startYards, second.drives, second.startYards], [4, 210, 1, 40]);
});

test("a game can start mid-game from a given state", () => {
  const [home, away] = [get("forge"), get("skyline")];
  // halftime, home leads 16-7, the away team receives the second-half kickoff
  const start = { quarter: 3, clock: 900, score: [16, 7] as [number, number], kickoff: 1 as const, openingReceiver: 0 as const };
  const { game, events } = simulateGame(home, away, config, { seed: 9, start });
  assert.equal(events[0].type, "kickoff");
  assert.equal(events[0].quarter, 3);
  assert.equal(events[0].offense, 1);
  assert.ok(game.score[0] >= 16 && game.score[1] >= 7);
  assert.equal(game.phase, "final");
  // with the ball: it is that offense's play from that spot
  const ball = { offense: 0 as const, down: 3, distance: 4, yardsToGoal: 30 };
  const first = createGame(home, away, { seed: 1, start: { quarter: 4, clock: 120, score: [20, 24], ball } });
  assert.deepEqual([first.quarter, first.clock, first.possession, first.down, first.distance, first.yardsToGoal, first.phase], [4, 120, 0, 3, 4, 30, "scrimmage"]);
  // a team leading at halftime wins more often than not
  const result = simulateSeries(home, away, config, 400, { seed: "start", start });
  assert.ok(result.wins[0] > result.wins[1] * 0.8);
  assert.equal(result.scores.every(([h, a]) => h >= 16 && a >= 7), true);
});

test("tied in the last minute on fourth down in its own half, a team punts; trailing, it goes", () => {
  const home = get("forge");
  const away = get("skyline");
  const ball = { offense: 0 as const, down: 4, distance: 6, yardsToGoal: 71 };
  const calls = (score: [number, number]) => {
    const tally: Record<string, number> = {};
    for (let seed = 0; seed < 300; seed++) {
      const call = callPlay(createGame(home, away, { seed, start: { quarter: 4, clock: 36, score, ball } }), config);
      tally[call] = (tally[call] ?? 0) + 1;
    }
    return tally;
  };
  assert.ok((calls([34, 34]).punt ?? 0) > 270);
  assert.equal(calls([30, 34]).punt, undefined);
});

test("events carry the timeouts each team has left, spent one at a time and restored at the half", () => {
  let calls = 0;
  for (let seed = 0; seed < 100; seed++) {
    const events = simulateGame(get("forge"), get("skyline"), config, { seed }).events;
    assert.deepEqual(events[0].timeouts, [3, 3]);
    events.forEach((e, i) => {
      const before = events[i - 1]?.timeouts ?? [3, 3];
      const half = e.quarter >= 3 && (events[i - 1]?.quarter ?? 1) < 3;
      for (const side of [0, 1] as const) {
        const spent = e.timeout === side ? 1 : 0;
        if (half) assert.deepEqual(e.timeouts, [3, 3]);
        else assert.equal(e.timeouts[side], before[side] - spent, `seed ${seed} play ${i}`);
      }
      if (e.timeout !== null) calls++;
    });
  }
  assert.ok(calls > 100);
});
