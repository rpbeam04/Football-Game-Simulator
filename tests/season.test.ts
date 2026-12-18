import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadConfig, loadFcsProfile, loadTeams } from "../src/data/load.ts";
import { loadSeasonData, teamsById } from "../src/data/season.ts";
import { realFormat2026 } from "../src/season/format.ts";
import { playoffField } from "../src/season/postseason.ts";
import { naiveRanking } from "../src/season/rankings.ts";
import { createSeason, simulateSeason } from "../src/season/season.ts";
import { championshipTeams, naiveStandings } from "../src/season/standings.ts";
import type { Conference, GameRecord, SeasonState } from "../src/season/types.ts";

const conference: Conference = { id: "c", name: "C", teams: ["a", "b", "c", "d"], divisions: null, championship: "topTwo" };
let n = 0;
const game = (home: string, away: string, score: [number, number], extra: Partial<GameRecord> = {}): GameRecord => ({
  id: String(n++), stage: "week-1", home, away, neutral: false, conference: true, score,
  winner: score[0] > score[1] ? home : away, ...extra,
});

test("standings break ties by head to head, then margin", () => {
  // a, b and c all finish 2-1 in conference; a beat b, b beat c, c beat a, so margin decides
  const records = [
    game("a", "b", [10, 7]), game("b", "c", [30, 0]), game("c", "a", [14, 13]),
    game("a", "d", [21, 0]), game("b", "d", [14, 13]), game("c", "d", [14, 10]),
  ];
  assert.deepEqual(naiveStandings(records, conference, "s"), ["b", "a", "c", "d"]);
  // with a better record than the others, a team simply leads
  assert.equal(naiveStandings([...records, game("a", "b", [10, 0])], conference, "s")[0], "a");
});

test("only conference games count in the standings", () => {
  const records = [game("a", "b", [10, 7], { conference: false }), game("c", "d", [7, 3])];
  assert.deepEqual(naiveStandings(records, conference, "s").slice(0, 2), ["c", "a"]);
});

test("title game teams: top two, or the best of each division", () => {
  const order = ["d", "a", "c", "b"];
  assert.deepEqual(championshipTeams(conference, order), ["d", "a"]);
  const divided: Conference = { ...conference, championship: "divisionWinners", divisions: { East: ["a", "b"], West: ["c", "d"] } };
  assert.deepEqual(championshipTeams(divided, order), ["d", "a"]);
  assert.deepEqual(championshipTeams({ ...conference, championship: null }, order), []);
});

test("the playoff takes the five best champions, then the best others, seeded by rank", () => {
  const ids = Array.from({ length: 20 }, (_, i) => `t${i}`);
  // t0 is the best team and each later one is a little worse
  const records = ids.map((id, i) => game(id, "fcs", [30 - i, 0], { conference: false }));
  const titleGames = ["t19", "t18", "t7", "t3", "t10", "t12", "t1"].map((winner, i) =>
    game(winner, "x", [7, 0], { id: `ch${i}`, stage: "championships", conference: false }),
  );
  const season = {
    alignment: { conferences: [{ ...conference, teams: ids }], independents: [] },
    records: [...records, ...titleGames],
  } as unknown as SeasonState;
  const { seeds, champions } = playoffField(season, { ranking: naiveRanking } as never);
  const ranked = naiveRanking(season.records, ids);
  const rank = (t: string) => ranked.indexOf(t);
  const topFive = [...champions].sort((x, y) => rank(x) - rank(y)).slice(0, 5);
  const others = ranked.filter((t) => !topFive.includes(t)).slice(0, 7);
  assert.equal(seeds.length, 12);
  assert.deepEqual(seeds, [...topFive, ...others].sort((x, y) => rank(x) - rank(y)));
  assert.ok(topFive.every((t) => seeds.includes(t)));
  assert.ok(champions.filter((t) => !topFive.includes(t)).every((t) => rank(t) >= 0));
});

test("a real season plays every game once, replays from its seed and crowns one champion", () => {
  const path = fileURLToPath(new URL("../data/teams/fbs-2026.json", import.meta.url));
  const data = loadSeasonData(2026);
  const format = realFormat2026(data.schedule);
  const teams = teamsById(loadTeams(path), loadFcsProfile(path), data.fcs);
  const config = loadConfig(2026);
  const run = (seed: string) => simulateSeason(createSeason(format, data.alignment, 2026, seed), format, teams, config);

  const season = run("t");
  const played = (stage: string) => season.records.filter((r) => r.stage === stage).length;
  assert.equal(season.records.filter((r) => r.stage.startsWith("week-")).length, data.schedule.length);
  assert.deepEqual(
    ["championships", "cfp-first-round", "cfp-quarterfinals", "cfp-semifinals", "cfp-final"].map(played),
    [10, 4, 4, 2, 1],
  );
  assert.equal(new Set(season.records.map((r) => r.id)).size, season.records.length);
  assert.deepEqual(run("t").records, season.records);
  assert.notDeepEqual(run("u").records, season.records);
});
