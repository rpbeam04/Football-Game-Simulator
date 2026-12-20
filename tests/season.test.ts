import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { TeamStats } from "../src/engine/boxScore.ts";
import { addSeason, emptyAggregate, mergeAggregates, type SeasonSummary } from "../src/season/aggregate.ts";
import { CATEGORIES, rankTeams, teamTotals } from "../src/season/stats.ts";
import { loadConfig, loadFcsProfile, loadTeams } from "../src/data/load.ts";
import { simulateGame } from "../src/engine/game.ts";
import { loadKalmanParams, loadPlayers, loadRankingParams, loadSeasonData } from "../src/data/season.ts";
import { realFormat2026 } from "../src/season/format.ts";
import { fieldOf, playoffField, POSTSEASONS, postseasonFormat, type PostseasonKey } from "../src/season/postseason.ts";
import { apRanking, holdIdleTeams, honorHeadToHead, naiveRanking } from "../src/season/rankings.ts";
import { startBeliefs, updateBeliefs } from "../src/season/kalman.ts";
import { actualTeam, createSeason, gameSeed, playNextStage, simulateSeason, stagesOf } from "../src/season/season.ts";
import { conferenceTable, isRegular } from "../src/season/summary.ts";
import { teamsById } from "../src/season/teams.ts";
import { championshipTeams, naiveStandings } from "../src/season/standings.ts";
import type { Conference, GameRecord, SeasonFormat, SeasonState } from "../src/season/types.ts";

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

test("a conference table tells the divisions apart and counts division games", () => {
  const divided: Conference = { ...conference, championship: "divisionWinners", divisions: { East: ["a", "b"], West: ["c", "d"] } };
  const season = { records: [game("a", "b", [10, 7]), game("a", "c", [7, 3]), game("c", "d", [7, 10])], seed: "s" } as unknown as SeasonState;
  const rows = conferenceTable(season, { standings: naiveStandings } as unknown as SeasonFormat, divided);
  const a = rows.find((r) => r.team === "a")!;
  assert.deepEqual([a.division, a.conference, a.inDivision], ["East", "2-0", "1-0"]);
  assert.equal(rows.find((r) => r.team === "d")!.division, "West");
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
  const format = realFormat2026(data.schedule, loadRankingParams(), loadKalmanParams());
  const teams = teamsById(loadTeams(path), loadFcsProfile(path), data.fcs);
  const config = loadConfig(2026);
  const run = (seed: string) => simulateSeason(createSeason(format, data, seed), format, teams, config);

  const season = run("t");
  const played = (stage: string) => season.records.filter((r) => r.stage === stage).length;
  assert.equal(season.records.filter(isRegular).length, data.schedule.length);
  // Army-Navy is scheduled after the championship week, so it is played after the championships and before the playoff
  const order = stagesOf(season, format).map((s) => s.id);
  assert.deepEqual(order.slice(-6, -4), ["championships", "late-15"]);
  assert.deepEqual(season.records.filter((r) => r.stage === "late-15").map((r) => [r.home, r.away]), [["army", "navy"]]);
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
  // a split series: a won in the season, b won the rematch (the championship) and has the better record, so b goes first
  assert.deepEqual(honorHeadToHead(["a", "b"], [win("a", "b"), win("a", "x"), win("b", "y"), win("b", "a"), win("x", "a")]), ["b", "a"]);
  // the same split series with the rematch winner on the worse record: the better record stays ahead
  assert.deepEqual(honorHeadToHead(["a", "b"], [win("a", "b"), win("b", "a"), win("a", "x"), win("a", "y"), win("z", "b")]), ["a", "b"]);
  // teams that never played, or are not next to each other, are left alone
  assert.deepEqual(honorHeadToHead(["a", "c", "b"], [win("b", "a")]), ["a", "c", "b"]);
  assert.deepEqual(honorHeadToHead(["a", "b"], [win("a", "x"), win("b", "x")]), ["a", "b"]);
});

test("games keep box scores unless asked not to, and a game replays to the same score", async () => {
  const { gameSeed } = await import("../src/season/season.ts");
  const { simulateGame } = await import("../src/engine/game.ts");
  const path = fileURLToPath(new URL("../data/teams/fbs-2026.json", import.meta.url));
  const data = loadSeasonData(2026);
  const format = realFormat2026(data.schedule, loadRankingParams());
  const teams = teamsById(loadTeams(path), loadFcsProfile(path), data.fcs);
  const config = loadConfig(2026);
  const season = createSeason(format, data, "box");
  const first = playNextStage(season, format, teams, config);
  assert.ok(first.every((g) => g.stats && g.stats[0].points === g.score[0] && g.stats[1].points === g.score[1]));
  // replaying from the seed gives the same game, which is how the page shows plays on demand
  const g = first[0];
  const again = simulateGame(teams.get(g.home)!, teams.get(g.away)!, config, { seed: gameSeed(season, g), neutralSite: g.neutral });
  assert.deepEqual(again.game.score, g.score);
  const bare = playNextStage(createSeason(format, data, "box"), format, teams, config, false);
  assert.ok(bare.every((r) => r.stats === undefined));
  assert.deepEqual(bare.map((r) => r.score), first.map((r) => r.score));
});

test("team totals and category rankings", () => {
  const side = (points: number, yards: number): TeamStats => ({ ...teamTotals([]).get("x")?.own, points, rushYards: yards, passYards: 0, sackYards: 0, plays: 10, byQuarter: [] }) as TeamStats;
  const stats = (a: [number, number], b: [number, number]): GameRecord["stats"] => [side(...a), side(...b)];
  const records = [
    game("a", "b", [30, 10], { stats: stats([30, 400], [10, 200]) }),
    game("a", "c", [20, 10], { stats: stats([20, 300], [10, 100]) }),
    game("b", "c", [7, 6], { stats: stats([7, 150], [6, 100]) }),
  ];
  const totals = teamTotals(records);
  assert.equal(totals.get("a")!.games, 2);
  assert.equal(totals.get("a")!.own.points, 50);
  assert.equal(totals.get("a")!.allowed.points, 20);
  const category = (id: string) => CATEGORIES.find((c) => c.id === id)!;
  // best first: highest scoring offense, but lowest scoring defense
  assert.deepEqual(rankTeams(totals, category("scoringOffense"), ["a", "b", "c", "z"]).map((r) => r.team), ["a", "b", "c"]);
  assert.deepEqual(rankTeams(totals, category("scoringDefense"), ["a", "b", "c"]).map((r) => r.team), ["b", "a", "c"].sort((x, y) => category("scoringDefense").value(totals.get(x)!) - category("scoringDefense").value(totals.get(y)!)));
  assert.equal(category("scoringOffense").value(totals.get("a")!), 25);
});

test("many seasons add up, and adding in any order gives the same totals", () => {
  const season = (champion: string, finalist: string, top: string[]): SeasonSummary => ({
    champion, finalist, playoff: [champion, finalist], top25: top, conferenceChampions: [champion],
    records: { [champion]: [12, 1, 8, 1], [finalist]: [11, 2, 7, 2] },
  });
  const one = season("a", "b", ["a", "b", "c"]);
  const two = season("b", "a", ["b", "a"]);
  const left = addSeason(addSeason(emptyAggregate(), one), two);
  const merged = mergeAggregates(addSeason(emptyAggregate(), two), addSeason(emptyAggregate(), one));
  assert.deepEqual(merged, left);
  assert.equal(left.seasons, 2);
  assert.deepEqual(left.champion, { a: 1, b: 1 });
  assert.deepEqual(left.playoff, { a: 2, b: 2 });
  assert.deepEqual(left.top25.a, { seasons: 2, top10: 2, places: 3 });
  assert.deepEqual(left.records.a, [23, 3, 15, 3]);
});

test("the preseason poll starts from talent and where each team finished last season", () => {
  const rank = apRanking(loadRankingParams());
  const teams = ["a", "b", "c", "d"];
  const talent = { a: 2, b: 1, c: 0, d: -1 };
  assert.deepEqual(rank({ records: [], teams, talent, history: [] }), ["a", "b", "c", "d"]);
  // d has the least talent but finished first last season: it moves up past c at least, and a stays on top
  const order = rank({ records: [], teams, talent, history: [], lastFinal: ["d"] });
  assert.ok(order.indexOf("d") < order.indexOf("c"));
  assert.equal(order[0], "a");
});

test("teams that did not play keep their order, and only teams that played can pass them", () => {
  const history = [["a", "b", "c", "d", "e"], ["a", "b", "c", "d", "e"]];
  // only a and d played in the latest stage (round 1); the new scores put the idle teams in the order e, c, b
  const records = [game("a", "x", [10, 7], { round: 1 }), game("d", "y", [10, 7], { round: 1 })];
  const scored = ["e", "c", "d", "b", "a"];
  // the idle teams fill their own slots in their previous order, b, c, e; a and d stay where they were scored
  assert.deepEqual(holdIdleTeams(scored, records, history), ["b", "c", "d", "e", "a"]);
  // with no idle teams nothing moves
  const everyone = ["a", "b", "c", "d", "e"].map((t) => game(t, "z", [1, 0], { round: 1 }));
  assert.deepEqual(holdIdleTeams(scored, everyone, history), scored);
});

test("conference terms move a Big 12 team above an otherwise equal SEC team", () => {
  const params = loadRankingParams();
  assert.ok(params.conference["Big 12"] > 0 && params.conference["SEC"] < 0);
  const teams = ["x", "y", "z"];
  // x and y played the same game against z, and x was ahead of y in the last poll
  const records = [game("x", "z", [28, 20], { conference: false }), game("y", "z", [28, 20], { conference: false })];
  const input = { records, teams, talent: {}, history: [["x", "y", "z"]] };
  assert.deepEqual(apRanking(params)({ ...input, conferences: { x: "ACC", y: "ACC", z: "ACC" } }).slice(0, 2), ["x", "y"]);
  assert.deepEqual(apRanking(params)({ ...input, conferences: { x: "SEC", y: "Big 12", z: "ACC" } }).slice(0, 2), ["y", "x"]);
});

test("winning the conference championship game adds a modest bonus to the poll score", () => {
  const params = loadRankingParams();
  assert.ok(params.champion > 0 && params.champion < 2, "a couple of poll places, not a landslide");
  const teams = ["x", "y", "z"];
  // y leads x in the last poll; both beat z and w by the same scores, but only x's win over w was a title game
  const records = [game("x", "z", [28, 20], { conference: false }), game("y", "z", [28, 20], { conference: false }), game("y", "w", [24, 21], { conference: false })];
  const champion = { ...game("x", "w", [24, 21], { conference: false }), stage: "championships" } as GameRecord;
  const input = { records: [...records, champion], teams, talent: {}, history: [["y", "x", "z"]], conferences: {} };
  const withTitle = apRanking({ ...params, champion: 5 })(input);
  const without = apRanking({ ...params, champion: 0 })(input);
  assert.equal(withTitle[0], "x");
  assert.notEqual(without[0], withTitle[0]);
});

test("the strength filter moves both teams toward a surprising result, the surer team less", () => {
  const p = { ...loadKalmanParams(), drift: 0 };
  const beliefs = startBeliefs({ steady: [10, 2], shaky: [0, 6] });
  const game = { id: "g", stage: "week-1", home: "steady", away: "shaky", neutral: true, conference: false, score: [10, 30], winner: "shaky", round: 0 } as GameRecord;
  const next = updateBeliefs(beliefs, [game], p);
  assert.ok(next.steady.mu < 10 && next.shaky.mu > 0);
  assert.ok(10 - next.steady.mu < next.shaky.mu - 0, "the shaky team learns more");
  assert.ok(next.steady.variance < beliefs.steady.variance && next.shaky.variance < beliefs.shaky.variance);
  // a 60-point miss counts as much as the cap allows, no more
  const huge = updateBeliefs(beliefs, [{ ...game, score: [0, 70] }], p);
  const capped = updateBeliefs(beliefs, [{ ...game, score: [0, 10 + p.cap + 30] }], p);
  assert.equal(huge.shaky.mu, capped.shaky.mu);
});

test("an FCS opponent is believed at a fixed level and never updated", () => {
  const p = loadKalmanParams();
  const next = updateBeliefs(startBeliefs({ fbs: [5, 3] }), [{ id: "g", stage: "week-1", home: "fbs", away: "fcs-x", neutral: false, conference: false, score: [20, 17], winner: "fbs", round: 0 } as GameRecord], p);
  assert.deepEqual(Object.keys(next), ["fbs"]);
  assert.ok(next.fbs.mu < 5, "winning by less than the FCS level expects is a letdown");
});

test("a season with a strength filter draws hidden strengths, replays exactly, and learns from games", () => {
  const data = loadSeasonData(2026);
  const format = realFormat2026(data.schedule, loadRankingParams(), loadKalmanParams());
  const [a, b] = [createSeason(format, data, "k1"), createSeason(format, data, "k1")];
  assert.deepEqual(a.shifts, b.shifts);
  assert.notDeepEqual(a.shifts, createSeason(format, data, "k2").shifts);
  assert.ok(a.beliefs && Object.keys(a.beliefs).length === Object.keys(data.strength!).length);
  assert.equal(createSeason(realFormat2026(data.schedule, loadRankingParams()), data, "k1").beliefs, undefined);
  const before = a.beliefs!.georgia.variance;
  const teams = teamsById(loadTeams(new URL("../data/teams/fbs-2026.json", import.meta.url).pathname), loadFcsProfile(new URL("../data/teams/fbs-2026.json", import.meta.url).pathname), data.fcs);
  playNextStage(a, format, teams, loadConfig(2026), false);
  assert.ok(a.beliefs!.georgia.variance !== before);
});

test("an older season (2011) plays through with its own teams, conferences and no strength priors", () => {
  const data = loadSeasonData(2011);
  const path = new URL("../data/teams/fbs-2011.json", import.meta.url).pathname;
  const format = realFormat2026(data.schedule, loadRankingParams(), loadKalmanParams());
  const teams = teamsById(loadTeams(path), loadFcsProfile(path), data.fcs);
  const season = simulateSeason(createSeason(format, data, "old"), format, teams, loadConfig(2011), false);
  assert.equal(season.beliefs, undefined);
  assert.ok(data.alignment.conferences.some((c) => c.name === "Big East"));
  assert.equal(season.records.filter((r) => r.stage === "cfp-final").length, 1);
  assert.equal(season.records.filter(isRegular).length, data.schedule.length);
});

test("a played game replays from its seed with the same score, hidden strength and player lines included", () => {
  const data = loadSeasonData(2026);
  const format = realFormat2026(data.schedule, loadRankingParams(), loadKalmanParams());
  const path = new URL("../data/teams/fbs-2026.json", import.meta.url).pathname;
  const teams = teamsById(loadTeams(path), loadFcsProfile(path), data.fcs);
  const players = loadPlayers(2026)!;
  const season = createSeason(format, data, "replay");
  const [record] = playNextStage(season, format, teams, loadConfig(2026), true, players);
  assert.ok(record.players, "the game has player lines");
  const { game } = simulateGame(actualTeam(teams.get(record.home), season, format)!, actualTeam(teams.get(record.away), season, format)!, loadConfig(2026), { seed: gameSeed(season, record), neutralSite: record.neutral });
  assert.deepEqual([game.score[0], game.score[1]], record.score);
});

test("every postseason format plays its own bracket and crowns one champion", () => {
  const data = loadSeasonData(2026);
  const path = new URL("../data/teams/fbs-2026.json", import.meta.url).pathname;
  const teams = teamsById(loadTeams(path), loadFcsProfile(path), data.fcs);
  const config = loadConfig(2026);
  const shape: Record<PostseasonKey, [string, number][]> = {
    bcs: [["championships", 10], ["bowls", 4], ["cfp-final", 1]],
    cfp4: [["championships", 10], ["bowls", 4], ["cfp-semifinals", 2], ["cfp-final", 1]],
    cfp8: [["championships", 10], ["cfp-quarterfinals", 4], ["bowls", 4], ["cfp-semifinals", 2], ["cfp-final", 1]],
    cfp12: [["championships", 10], ["cfp-first-round", 4], ["cfp-quarterfinals", 4], ["cfp-semifinals", 2], ["cfp-final", 1]],
    cfp24: [["championships", 0], ["cfp-first-round", 8], ["cfp-round-of-16", 8], ["cfp-quarterfinals", 4], ["cfp-semifinals", 2], ["cfp-final", 1]],
  };
  assert.deepEqual(POSTSEASONS.map(([key]) => key), Object.keys(shape));
  for (const [key] of POSTSEASONS) {
    const format = realFormat2026(data.schedule, loadRankingParams(), undefined, key);
    const season = simulateSeason(createSeason(format, data, "bracket"), format, teams, config, false);
    for (const [stage, count] of shape[key]) assert.equal(season.records.filter((r) => r.stage === stage).length, count, `${key} ${stage}`);
    assert.equal(new Set(season.records.map((r) => r.id)).size, season.records.length, key);
    // every game of the bracket is played by two different teams, each of them in the field or a winner of an earlier round
    const field = fieldOf(season, format.playoff).seeds;
    assert.equal(field.length, format.playoff.size);
    for (const r of season.records.filter((g) => g.stage.startsWith("cfp-") && g.stage !== "cfp-first-round" && g.stage !== "cfp-round-of-16" && format.playoff.matches.find((m) => m.id === g.id)?.a && "seed" in format.playoff.matches.find((m) => m.id === g.id)!.a)) {
      assert.ok(field.includes(r.home) && field.includes(r.away), `${key} ${r.id}`);
    }
    // the better seed is the home team, and games at a campus are not neutral
    for (const r of season.records.filter((g) => g.stage.startsWith("cfp-"))) {
      assert.ok(field.indexOf(r.home) < field.indexOf(r.away), `${key} ${r.id} home is the better seed`);
      assert.equal(r.neutral, format.playoff.matches.find((m) => m.id === r.id)!.neutral);
    }
  }
  // the bowl week never repeats a team of the bracket, and its tie-ins hold
  for (const key of ["bcs", "cfp4", "cfp8"] as const) {
    const format = realFormat2026(data.schedule, loadRankingParams(), undefined, key);
    const season = simulateSeason(createSeason(format, data, "bowls"), format, teams, config, false);
    const field = fieldOf(season, format.playoff).seeds;
    const bowls = season.records.filter((r) => r.stage === "bowls");
    const bowlTeams = bowls.flatMap((r) => [r.home, r.away]);
    assert.equal(new Set(bowlTeams).size, bowlTeams.length, `${key} no team plays two bowls`);
    assert.ok(bowlTeams.every((t) => !field.includes(t)), `${key} bowl teams are not in the bracket`);
    assert.deepEqual(bowls.map((r) => r.label).sort(), format.playoff.bowls!.names.slice().sort());
    const conferenceOf = new Map(season.alignment.conferences.flatMap((c) => c.teams.map((t) => [t, c.id] as const)));
    const rose = bowls.find((r) => r.label === "Rose Bowl")!;
    const bigTen = season.records.find((r) => r.id === "championship-big-ten")!.winner;
    if (key === "bcs" && !field.includes(bigTen)) assert.ok([rose.home, rose.away].includes(bigTen), "the Big Ten champion plays in the Rose Bowl");
  }
  // the real semifinal bowls of the playoff era, in every format
  const hosts: Record<number, string[]> = { 2016: ["Peach Bowl", "Fiesta Bowl"], 2021: ["Orange Bowl", "Cotton Bowl"], 2024: ["Orange Bowl", "Cotton Bowl"], 2025: ["Fiesta Bowl", "Peach Bowl"] };
  for (const [year, names] of Object.entries(hosts)) {
    for (const [key] of POSTSEASONS) {
      const semis = postseasonFormat(key, Number(year)).matches.filter((m) => m.stage === "cfp-semifinals").map((m) => m.label);
      if (key !== "bcs") assert.deepEqual(semis, names, `${year} ${key}`);
    }
    assert.ok(!postseasonFormat("cfp8", Number(year)).bowls!.names.some((b) => names.includes(b)), `${year} bowl week avoids the semifinal hosts`);
  }
  // the 8-team field is the five best champions plus the best others; the 24-team field is the top 24 of the poll
  const eight = realFormat2026(data.schedule, loadRankingParams(), undefined, "cfp8");
  const season8 = simulateSeason(createSeason(eight, data, "bracket"), eight, teams, config, false);
  const champions = season8.records.filter((r) => r.stage === "championships").map((r) => r.winner);
  const rank = (t: string) => season8.polls.at(-1)!.indexOf(t);
  const topFive = [...champions].sort((a, b) => rank(a) - rank(b)).slice(0, 5);
  assert.ok(topFive.every((t) => fieldOf(season8, eight.playoff).seeds.includes(t)));
  const twentyFour = realFormat2026(data.schedule, loadRankingParams(), undefined, "cfp24");
  const season24 = simulateSeason(createSeason(twentyFour, data, "bracket"), twentyFour, teams, config, false);
  assert.deepEqual(fieldOf(season24, twentyFour.playoff).seeds, season24.polls.at(-1)!.slice(0, 24));
  assert.equal(postseasonFormat("cfp12").matches.length, 11);
});

test("no team plays twice in the opening weeks, in any season (week 0 is its own week)", () => {
  for (const year of [2005, 2007, 2011, 2016, 2021, 2024, 2025, 2026]) {
    const seen = new Set<string>();
    for (const g of loadSeasonData(year).schedule) {
      if (g.stage !== "week-0" && g.stage !== "week-1") continue; // later weeks have real makeup games (2005 hurricanes)
      for (const t of [g.home, g.away]) {
        if (t.startsWith("fcs-")) continue;
        assert.ok(!seen.has(`${g.stage}:${t}`), `${year} ${g.stage} ${t} plays twice`);
        seen.add(`${g.stage}:${t}`);
      }
    }
  }
  assert.ok(loadSeasonData(2026).schedule.some((g) => g.stage === "week-0"));
});
