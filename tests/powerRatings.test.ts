import assert from "node:assert/strict";
import { test } from "node:test";
import { loadConfig, loadTeams } from "../src/data/load.ts";
import { averageTeam, powerRatings } from "../src/engine/powerRatings.ts";
import { SKILLS } from "../src/engine/types.ts";

test("power ratings put a better team above a worse one, and replay exactly", () => {
  const config = loadConfig();
  const average = averageTeam(loadTeams());
  const shifted = (id: string, z: number) => {
    const all = Object.fromEntries(SKILLS.map((s) => [s, z])) as typeof average.offense;
    return { ...average, id, offense: all, defense: all };
  };
  const teams = [shifted("weak", -1), shifted("strong", 1)];
  const ratings = powerRatings(teams, config, 100);
  assert.deepEqual(ratings.map((r) => r.id), ["strong", "weak"]);
  assert.ok(ratings[0].margin > 0 && ratings[1].margin < 0);
  assert.deepEqual(powerRatings(teams, config, 100), ratings);
});
