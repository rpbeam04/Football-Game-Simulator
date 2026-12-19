import assert from "node:assert/strict";
import { test } from "node:test";
import { loadConfig } from "../src/data/load.ts";
import { contextShifts, fourthDownShifts } from "../src/engine/context.ts";

const { context } = loadConfig();

test("without context data nothing is shifted", () => {
  assert.equal(contextShifts(undefined, 3, 8, 40).completion, 0);
  assert.deepEqual(fourthDownShifts(undefined, 7, 2, 4), { go: 0, kick: 0 });
});

test("long third downs are harder to complete and easier to sack than first downs, and the goal line is harder to cross", () => {
  const first = contextShifts(context, 1, 10, 50);
  const third = contextShifts(context, 3, 12, 50);
  assert.ok(third.completion < first.completion);
  assert.ok(third.sack > first.sack);
  const goalLine = contextShifts(context, 1, 1, 1);
  assert.ok(goalLine.rushGain < first.rushGain);
});

test("teams trailing by two scores in the second half go for it more than teams leading by two scores", () => {
  const behind = fourthDownShifts(context, -14, 3, 8).go;
  const ahead = fourthDownShifts(context, 14, 3, 8).go;
  assert.ok(behind > ahead);
});
