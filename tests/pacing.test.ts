import assert from "node:assert/strict";
import { test } from "node:test";
import type { PlayEvent, Team } from "../src/engine/types.ts";
import { describePlay } from "../src/text/describe.ts";
import { deservesPause } from "../src/text/pacing.ts";

const play = (type: PlayEvent["type"], offense: 0 | 1, score: [number, number]) => ({ type, offense, score }) as unknown as PlayEvent;

test("the live feed pauses after scores and changes of possession only", () => {
  const events = [
    play("kickoff", 0, [0, 0]),
    play("rush", 0, [0, 0]),
    play("rush", 0, [6, 0]), // touchdown
    play("extraPoint", 0, [7, 0]),
    play("kickoff", 1, [7, 0]),
    play("punt", 1, [7, 0]),
    play("periodEnd", 1, [7, 0]),
    play("rush", 0, [7, 0]),
  ];
  assert.deepEqual(
    events.map((_, i) => deservesPause(events, i)),
    [false, false, true, true, false, true, false, false],
  );
});

test("a punt returned for a touchdown is not described by its net yards", () => {
  const teams = [{ name: "Home" }, { name: "Away" }] as unknown as [Team, Team];
  const punt = { ...play("punt", 0, [0, 6]), result: "return", yards: 0, touchdown: 1, timeout: null, penalty: null } as PlayEvent;
  assert.equal(describePlay(punt, teams), "Home punt, returned by Away. TOUCHDOWN Away!");
});

test("halftime gets a pause, the end of the other periods does not", () => {
  const end = (quarter: number) => ({ ...play("periodEnd", 0, [0, 0]), quarter }) as PlayEvent;
  const events = [play("rush", 0, [0, 0]), end(1), play("rush", 0, [0, 0]), end(2), play("kickoff", 1, [0, 0])];
  assert.deepEqual([1, 3].map((i) => deservesPause(events, i)), [false, true]);
});
