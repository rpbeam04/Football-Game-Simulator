import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadConfig, loadFcsProfile, loadTeams } from "../src/data/load.ts";
import { loadRankingParams, loadSeasonData } from "../src/data/season.ts";
import { realFormat2026 } from "../src/season/format.ts";
import { playoffField } from "../src/season/postseason.ts";
import { apRanking, honorHeadToHead, naiveRanking } from "../src/season/rankings.ts";
import { createSeason, simulateSeason } from "../src/season/season.ts";
import { teamsById } from "../src/season/teams.ts";
import { championshipTeams, naiveStandings } from "../src/season/standings.ts";
import type { Conference, GameRecord, SeasonState } from "../src/season/types.ts";

const conference: Conference = { id: "c", name: "C", teams: ["a", "b", "c", "d"], divisions: null, championship: "topTwo" };
let n = 0;
const game = (home: string, away: string, score: [number, number], extra: Partial<GameRecord> = {}): GameRecord => ({
  id: String(n++), stage: "week-1", home, away, neutral: false, conference: true, score,
  winner: score[0] > score[1] ? home : away, round: 0, ...extra,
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
  const all = [...records, ...titleGames];
  const ranked = naiveRanking({ records: all, teams: ids, talent: {}, history: [] });
  const season = { records: all, polls: [ranked] } as unknown as SeasonState;
  const { seeds, champions } = playoffField(season);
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
  const format = realFormat2026(data.schedule, loadRankingParams());
  const teams = teamsById(loadTeams(path), loadFcsProfile(path), data.fcs);
  const config = loadConfig(2026);
  const run = (seed: string) => simulateSeason(createSeason(format, data, seed), format, teams, config);

  const season = run("t");
  const played = (stage: string) => season.records.filter((r) => r.stage === stage).length;
  assert.equal(season.records.filter((r) => r.stage.startsWith("week-")).length, data.schedule.length);
  assert.deepEqual(
    ["championships", "cfp-first-round", "cfp-quarterfinals", "cfp-semifinals", "cfp-final"].map(played),
    [10, 4, 4, 2, 1],
  );
  assert.equal(new Set(season.records.map((r) => r.id)).size, season.records.length);
  // a poll before the season, after every week and after the championships
  const weeks = new Set(data.schedule.map((g) => g.stage)).size;
  assert.equal(season.polls.length, 1 + weeks + 1);
  assert.ok(season.polls.every((poll) => poll.length === 138));
  assert.deepEqual(run("t").records, season.records);
  assert.notDeepEqual(run("u").records, season.records);
});

test("the AP model starts from talent, then lets results take over", () => {
  const rank = apRanking(loadRankingParams());
  const teams = ["a", "b", "c", "d"];
  const talent = { a: 2, b: 1, c: 0, d: -1 };
  assert.deepEqual(rank({ records: [], teams, talent, history: [] }), ["a", "b", "c", "d"]);

  // after ten weeks, the low-talent team d is 10-0 and the high-talent team a is 5-5, against the same opponents
  const records: GameRecord[] = [];
  const opponents = Array.from({ length: 10 }, (_, i) => `x${i}`);
  opponents.forEach((x, i) => {
    records.push(game("d", x, [30, 10], { conference: false, round: i }));
    records.push(game("a", x, i < 5 ? [30, 10] : [10, 30], { conference: false, round: i }));
  });
  const history = [["a", "b", "c", "d"]];
  const order = rank({ records, teams, talent, history });
  assert.ok(order.indexOf("d") < order.indexOf("a"));
});

test("a loss costs a ranked team more than it costs a team ranked below it", () => {
  const rank = apRanking(loadRankingParams());
  const teams = ["a", "b", "c"];
  const records = [
    game("a", "x", [28, 20], { conference: false }), game("b", "x", [28, 20], { conference: false }),
    game("c", "x", [28, 20], { conference: false }),
  ];
  const before = rank({ records, teams, talent: {}, history: [["a", "b", "c"]] });
  assert.deepEqual(before, ["a", "b", "c"]);
  records.push(game("a", "y", [10, 24], { conference: false, round: 1 }));
  const after = rank({ records, teams, talent: {}, history: [["a", "b", "c"], ["a", "b", "c"]] });
  assert.ok(after.indexOf("a") > 0);
});

test("head to head puts the winner first when neighbors have the same record or the lower one is better", () => {
  const win = (winner: string, loser: string) => game(winner, loser, [20, 10], { conference: false });
  // a and b are both 1-1 and b beat a
  assert.deepEqual(honorHeadToHead(["a", "b"], [win("b", "a"), win("a", "x"), win("x", "b")]), ["b", "a"]);
  // the lower-ranked team has the better record: 2-0 b beat 1-1 a
  assert.deepEqual(honorHeadToHead(["a", "b"], [win("b", "a"), win("a", "x"), win("b", "y")]), ["b", "a"]);
  // a has the better record (2-1 against 1-1... b won head to head but lost to y), so a stays ahead
  assert.deepEqual(honorHeadToHead(["a", "b"], [win("b", "a"), win("a", "x"), win("a", "z"), win("a", "w"), win("y", "b")]), ["a", "b"]);
  // teams that never played, or are not next to each other, are left alone
  assert.deepEqual(honorHeadToHead(["a", "c", "b"], [win("b", "a")]), ["a", "c", "b"]);
  assert.deepEqual(honorHeadToHead(["a", "b"], [win("a", "x"), win("b", "x")]), ["a", "b"]);
});
