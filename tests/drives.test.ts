import assert from "node:assert/strict";
import { test } from "node:test";
import { loadConfig, loadTeams } from "../src/data/load.ts";
import { drives, driveYards } from "../src/engine/drives.ts";
import { simulateGame } from "../src/engine/game.ts";
import { driveResult } from "../src/text/drives.ts";

test("drives cover every play in order, and yards match where the ball went", () => {
  const config = loadConfig(2026);
  const [home, away] = loadTeams();
  for (let seed = 0; seed < 200; seed++) {
    const { events } = simulateGame(home, away, config, { seed });
    const list = drives(events);
    assert.deepEqual(list.flatMap((d) => d.events), events);
    for (const drive of list) {
      assert.ok(drive.events.every((e) => e.type === "periodEnd" || e.type === "extraPoint" || e.type === "twoPoint" || e.offense === drive.offense));
      driveResult(drive);
      // a drive that ends in a punt stands where its first snap was, less the yards gained
      const last = drive.snaps[drive.snaps.length - 1];
      if (last?.type === "punt") {
        assert.equal(drive.snaps[0].yardsToGoal - driveYards(drive), last.yardsToGoal, `seed ${seed}`);
      }
    }
  }
});
