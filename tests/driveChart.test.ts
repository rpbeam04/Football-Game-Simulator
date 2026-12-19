import assert from "node:assert/strict";
import { test } from "node:test";
import { findTeam, loadConfig, loadTeams } from "../src/data/load.ts";
import { simulateGame } from "../src/engine/game.ts";
import { downLines, following, place, span } from "../src/web/driveSpans.ts";

const config = loadConfig();
const teams = loadTeams();

test("drive chart bars account for every yard: each play ends where the next one begins", () => {
  let ordinary = 0;
  let returned = 0;
  for (let seed = 0; seed < 300; seed++) {
    const events = simulateGame(findTeam(teams, "forge"), findTeam(teams, "skyline"), config, { seed }).events;
    events.forEach((e, i) => {
      const next = following(events, i);
      const { from, to } = span(e, next);
      assert.ok(from >= 0 && from <= 100 && to >= 0 && to <= 100, "stays on the field");
      if (!next || next.type === "kickoff" || e.touchdown !== null || e.type === "fieldGoal") return;
      if (next.quarter > 4 && next.quarter !== e.quarter) return; // overtime starts from the 25
      assert.equal(to, place(next.offense, next.yardsToGoal)); // including returns after kicks and turnovers
      if (["rush", "pass", "sack", "kneel"].includes(e.type) && !e.penalty && next.offense === e.offense && e.result !== "incomplete") {
        // an ordinary play: the bar is its gain
        ordinary++;
        assert.equal(to, place(e.offense, e.yardsToGoal) + (e.offense === 0 ? e.yards : -e.yards));
      }
      if (e.result === "interception" && to !== from) returned++;
    });
  }
  assert.ok(ordinary > 1000);
  assert.ok(returned > 0, "an interception's bar runs to where the other team's next play starts");
});

test("the lines show the next snap and the yards it needs", () => {
  const events = simulateGame(findTeam(teams, "forge"), findTeam(teams, "skyline"), config, { seed: 3 }).events;
  let checked = 0;
  events.forEach((e, i) => {
    const lines = downLines(following(events, i));
    if (!lines) return;
    checked++;
    assert.ok(lines.scrimmage >= 0 && lines.scrimmage <= 100 && lines.toGain >= 0 && lines.toGain <= 100);
    // a team drives toward the goal it attacks: the line to gain is nearer to it than the ball
    const next = following(events, i)!;
    assert.ok(next.offense === 0 ? lines.toGain >= lines.scrimmage : lines.toGain <= lines.scrimmage);
  });
  assert.ok(checked > 100);
});
