import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { leagueOf, loadConfig, loadFcsProfile, loadTeams, nflRules } from "../src/data/load.ts";
import { loadBroadcast, loadKalmanParams, loadPlayers, loadSeasonData } from "../src/data/season.ts";
import { simulateGame } from "../src/engine/game.ts";
import { lateFourthShifts, onsideKick, onsideOutcome, twoPointChance, walkOffKickChance } from "../src/engine/lategame.ts";
import { quarterbackById, withQuarterback } from "../src/engine/quarterback.ts";
import { listedDefenders, withoutDefenders } from "../src/engine/defenders.ts";
import { listedReceivers, withoutReceivers } from "../src/engine/receivers.ts";
import { createRng } from "../src/engine/rng.ts";
import type { Rules } from "../src/engine/types.ts";
import { byKickoff } from "../src/season/broadcast.ts";
import { nflFormat } from "../src/season/nflFormat.ts";
import { nflPostseason } from "../src/season/nflPostseason.ts";
import { nflStandings } from "../src/season/nflStandings.ts";
import { slotTeam } from "../src/season/postseason.ts";
import { passerFor, quarterbackOut } from "../src/season/quarterbacks.ts";
import { createSeason, playNextStage, simulateSeason, stagesOf } from "../src/season/season.ts";
import { defendersOut } from "../src/season/defenders.ts";
import { receiverOut, receiversOut } from "../src/season/receivers.ts";
import { champion } from "../src/season/summary.ts";
import { teamsById } from "../src/season/teams.ts";
import type { Conference, GameRecord } from "../src/season/types.ts";

const path = (year: number) => fileURLToPath(new URL(`../data/nfl/teams/nfl-${year}.json`, import.meta.url));

// Two divisions of two teams: east (a, b) and west (c, d)
const conference: Conference = { id: "x", name: "X", teams: ["a", "b", "c", "d"], divisions: { East: ["a", "b"], West: ["c", "d"] }, championship: null };
let n = 0;
const game = (home: string, away: string, score: [number, number], extra: Partial<GameRecord> = {}): GameRecord => ({
  id: String(n++), stage: "week-1", home, away, neutral: false, conference: true, score,
  winner: score[0] === score[1] ? "" : score[0] > score[1] ? home : away, round: 0, ...extra,
});

test("a division is decided by record, then head to head", () => {
  const records = [game("a", "b", [10, 7]), game("b", "a", [10, 7]), game("c", "d", [10, 0]), game("d", "c", [3, 0])];
  // a and b split their games, so neither leads: their order falls to the later steps; c and d split too
  const order = nflStandings(records, conference, "s");
  assert.equal(order.length, 4);
  const sweep = [...records, game("a", "b", [20, 0])];
  assert.equal(nflStandings(sweep, conference, "s")[0], "a");
});

test("division winners are seeded ahead of better wild-card records", () => {
  const records = [
    game("a", "b", [10, 0]), game("a", "c", [10, 0]), game("a", "d", [10, 0]),
    game("b", "c", [10, 0]), game("b", "d", [10, 0]),
    game("d", "c", [10, 0]), // a 3-0, b 2-1, d 1-2, c 0-3
  ];
  // d wins the West by beating c, even though b (a wild card) has the better record
  assert.deepEqual(nflStandings(records, conference, "s"), ["a", "d", "b", "c"]);
});

test("ties count half a win", () => {
  const records = [game("a", "b", [7, 7]), game("c", "d", [7, 0]), game("a", "c", [3, 0])];
  const order = nflStandings(records, conference, "s");
  assert.deepEqual(order.slice(0, 2).sort(), ["a", "c"]);
});

test("the playoff reseeds: the top seed plays the worst seed left", () => {
  const spec = nflPostseason(2024);
  assert.equal(spec.size, 14);
  assert.equal(nflPostseason(2018).size, 12);
  const seeds = Array.from({ length: 14 }, (_, i) => `t${i + 1}`); // AFC t1-t7, NFC t8-t14
  const winners: Record<string, string> = { "nfl-wc-afc-2v7": "t7", "nfl-wc-afc-3v6": "t3", "nfl-wc-afc-4v5": "t4" };
  const divisional = spec.matches.filter((m) => m.id.startsWith("nfl-div-afc"));
  const [top, other] = divisional.map((m) => [slotTeam(m.a, seeds, (id) => winners[id]), slotTeam(m.b, seeds, (id) => winners[id])]);
  assert.deepEqual(top, ["t1", "t7"]);
  assert.deepEqual(other, ["t3", "t4"]);
  // before the wild-card games are played, nobody is known
  assert.equal(slotTeam(divisional[0].b, seeds, () => undefined), undefined);
});

test("overtime: only the regular season can end in a tie, and overtime is timed", () => {
  const config = loadConfig(2024, "nfl");
  const [home, away] = loadTeams(path(2024)).slice(0, 2);
  let overtime = 0;
  for (let seed = 0; seed < 400; seed++) {
    const regular = simulateGame(home, away, config, { seed });
    const playoff = simulateGame(home, away, config, { seed, playoff: true });
    assert.notEqual(playoff.game.score[0], playoff.game.score[1], `playoff game ${seed} ended tied`);
    if (regular.game.quarter > 4) {
      overtime += 1;
      assert.ok(regular.events.some((e) => e.quarter > 4 && e.clock > 0), "overtime plays run on a clock");
    }
  }
  assert.ok(overtime > 5 && overtime < 80, `${overtime} of 400 games went to overtime`);
});

test("overtime rules change with the era", () => {
  const ending = (rules: Rules) => (rules.overtime.kind === "nfl" ? rules.overtime.ending : "college");
  assert.equal(ending(nflRules(2002).regular), "suddenDeath");
  assert.equal(ending(nflRules(2013).regular), "modified");
  assert.equal(ending(nflRules(2023).playoff), "bothPossess");
  assert.equal(ending(nflRules(2023).regular), "modified");
  assert.equal(ending(nflRules(2025).regular), "bothPossess");
});

test("a whole NFL season plays out to a Super Bowl champion", () => {
  assert.equal(leagueOf(path(2024)), "nfl");
  const data = loadSeasonData(2024, "nfl");
  const format = nflFormat(data.schedule, loadKalmanParams("nfl"), 2024);
  const teams = teamsById(loadTeams(path(2024)), loadFcsProfile(path(2024)), data.fcs);
  const season = simulateSeason(createSeason(format, data, "t1"), format, teams, loadConfig(2024, "nfl"), false);
  const regular = season.records.filter((r) => r.stage.startsWith("week-"));
  assert.equal(regular.length, 272);
  const playoff = season.records.filter((r) => r.stage.startsWith("nfl-"));
  assert.equal(playoff.length, 13); // 6 + 4 + 2 + 1
  assert.equal(season.records.filter((r) => r.stage === "nfl-super-bowl").length, 1);
  assert.ok(champion(season), "there is a champion");
  assert.ok(playoff.every((r) => r.winner !== ""), "no tie in the playoff");
});

/** Plays a 2024 season with broadcast data and returns every game as shown (the schedule of a week is set from what came before it). */
function broadcastSeason(seed: string) {
  const data = loadSeasonData(2024, "nfl");
  const format = nflFormat(data.schedule, loadKalmanParams("nfl"), 2024, loadBroadcast());
  const teams = teamsById(loadTeams(path(2024)), loadFcsProfile(path(2024)), data.fcs);
  const season = simulateSeason(createSeason(format, data, seed), format, teams, loadConfig(2024, "nfl"), false);
  return season.records;
}

test("every game has a window and channel, and the networks follow the conference rules", () => {
  const records = broadcastSeason("b1");
  assert.ok(records.every((r) => r.broadcast), "all games have a broadcast");
  const conf = new Map(loadSeasonData(2024, "nfl").alignment.conferences.flatMap((c) => c.teams.map((t) => [t, c.id] as const)));
  const weeks = new Map<string, typeof records>();
  for (const r of records.filter((r) => r.stage.startsWith("week-"))) weeks.set(r.stage, [...(weeks.get(r.stage) ?? []), r]);
  for (const [week, games] of weeks) {
    const at = (time: string, day = "Sun") => games.filter((r) => r.broadcast!.day === day && r.broadcast!.time === time);
    assert.ok(at("8:20 PM").length === 1 && at("8:20 PM")[0].broadcast!.channel === "NBC", `${week}: one Sunday night game on NBC`);
    assert.ok(at("8:15 PM", "Mon").every((r) => r.broadcast!.channel === "ESPN"));
    // Sunday afternoon games are on CBS or FOX, and no more than two are cross-flexed
    const afternoon = games.filter((r) => r.broadcast!.day === "Sun" && ["1:00 PM", "4:05 PM", "4:25 PM"].includes(r.broadcast!.time));
    assert.ok(afternoon.every((r) => ["CBS", "FOX"].includes(r.broadcast!.channel)));
    const flexed = afternoon.filter((r) => (conf.get(r.away) === "afc" ? "CBS" : "FOX") !== r.broadcast!.channel);
    assert.ok(flexed.every((r) => conf.get(r.home) === conf.get(r.away)), "only games inside a conference are flexed");
    assert.ok(new Set(at("4:25 PM").map((r) => r.broadcast!.channel)).size <= 1, "one network has the 4:25 games");
  }
  assert.ok(records.filter((r) => r.stage === "nfl-conference").every((r) => ["CBS", "FOX"].includes(r.broadcast!.channel)));
});

test("broadcasts repeat for a seed, vary between seeds, and favor strong, well-known teams", () => {
  const key = (rs: GameRecord[]) => rs.map((r) => `${r.id}${r.broadcast!.day}${r.broadcast!.time}`).join();
  assert.equal(key(broadcastSeason("b2")), key(broadcastSeason("b2")));
  assert.notEqual(key(broadcastSeason("b2")), key(broadcastSeason("b3")));
  const nights = new Map<string, number>();
  for (const seed of ["p1", "p2", "p3", "p4"]) {
    for (const r of broadcastSeason(seed).filter((r) => r.stage.startsWith("week-") && ["8:20 PM", "8:15 PM"].includes(r.broadcast!.time))) {
      for (const t of [r.home, r.away]) nights.set(t, (nights.get(t) ?? 0) + 1);
    }
  }
  assert.ok((nights.get("dallas-cowboys") ?? 0) > 2 * (nights.get("jacksonville-jaguars") ?? 0), "the Cowboys get more prime time than the Jaguars");
});

test("games sort by kickoff, and the playoff has a schedule", () => {
  const records = broadcastSeason("k1");
  const week = records.filter((r) => r.stage === "week-5");
  const sorted = byKickoff(week).map((r) => `${r.broadcast!.day} ${r.broadcast!.time}`);
  assert.equal(sorted[0].startsWith("Thu"), week.some((r) => r.broadcast!.day === "Thu"));
  assert.ok(sorted.at(-1)!.startsWith("Mon"), "Monday night is last");
  assert.ok(sorted.indexOf("Sun 8:20 PM") > sorted.lastIndexOf("Sun 4:25 PM"), "Sunday night follows the late games");
  const wild = records.filter((r) => r.stage === "nfl-wild-card");
  assert.deepEqual(byKickoff(wild).map((r) => r.id), wild.map((r) => r.id), "playoff games come out in kickoff order");
  assert.equal(new Set(wild.map((r) => `${r.broadcast!.day} ${r.broadcast!.time}`)).size, 6, "each wild-card game has its own window");
  const bowl = records.find((r) => r.stage === "nfl-super-bowl")!;
  assert.equal(`${bowl.broadcast!.day} ${bowl.broadcast!.time}`, "Sun 6:30 PM");
});

test("an NFL season with player names keeps player lines that add up to the team box scores", () => {
  const data = loadSeasonData(2024, "nfl");
  const players = loadPlayers(2024, "nfl");
  assert.ok(players && Object.keys(players.teams).length === 32, "all 32 teams have players");
  const format = nflFormat(data.schedule, loadKalmanParams("nfl"), 2024);
  const teams = teamsById(loadTeams(path(2024)), loadFcsProfile(path(2024)), data.fcs);
  const season = createSeason(format, data, "pl1");
  for (let i = 0; i < 2; i++) playNextStage(season, format, teams, loadConfig(2024, "nfl"), true, players);
  const withPlayers = season.records.filter((r) => r.players);
  assert.equal(withPlayers.length, season.records.length);
  for (const r of withPlayers.slice(0, 8)) {
    r.players!.forEach((lines, side) => {
      const yards = Object.values(lines).reduce((sum, p) => sum + p.passYards, 0);
      assert.equal(yards, r.stats![side].passYards, "player passing adds up to the team's");
      assert.ok(Object.values(lines).some((p) => p.carries > 0), "ball carriers have names");
    });
  }
});

test("a game at a Pacific time team never kicks off at 1:00 PM Eastern", () => {
  const data = loadSeasonData(2025, "nfl");
  const format = nflFormat(data.schedule, loadKalmanParams("nfl"), 2025, loadBroadcast());
  const pacific = new Set(["seattle-seahawks", "san-francisco-49ers", "los-angeles-rams", "los-angeles-chargers", "las-vegas-raiders"]);
  let hosted = 0;
  for (const seed of ["w1", "w2", "w3"]) {
    const season = createSeason(format, data, seed);
    for (const stage of stagesOf(season, format).filter((s) => /^(week|late)-/.test(s.id))) {
      for (const g of stage.games(season, format)) {
        if (!pacific.has(g.home) || !g.broadcast) continue;
        hosted += 1;
        assert.notEqual(g.broadcast.time, "1:00 PM", `${g.home} hosts at ${g.broadcast.day} ${g.broadcast.time}`);
      }
    }
  }
  assert.ok(hosted > 40, "the check saw the Pacific time teams' home games");
});

test("a passer moves his team by how far he is from its usual mix, and the usual mix plays the team as rated", () => {
  const team = loadTeams(path(2024)).find((t) => t.id === "kansas-city-chiefs")!;
  const [first, second] = team.quarterbacks!;
  assert.ok(first.plays > second.plays, "passers are listed most used first");
  assert.equal(team.quarterbacks!.at(-1)!.id, "replacement");
  assert.equal(quarterbackById(team, "nobody-listed")!.id, "replacement");
  // better than the mix means a better offense; the replacement (no dropbacks of his own) is below a first choice
  const better = withQuarterback(team, first);
  const worse = withQuarterback(team, quarterbackById(team, "replacement"));
  assert.ok(better.offense.completion > worse.offense.completion || better.offense.sack > worse.offense.sack);
  // a team with a single listed passer is not moved by him: he is the mix
  const solo = { ...team, quarterbacks: [first] };
  const alone = withQuarterback(solo, first).offense;
  for (const skill of Object.keys(team.offense) as (keyof typeof alone)[]) assert.ok(Math.abs(alone[skill] - team.offense[skill]) < 1e-9);
});

test("a first-choice quarterback misses games in runs, at the rate the data gives, and the same every time", () => {
  const rates = loadConfig(2024, "nfl").availability!;
  const rounds = Array.from({ length: 18 }, (_, i) => i);
  const season = (seed: string) => rounds.map((r) => quarterbackOut(seed, "buffalo-bills", r, rates));
  assert.deepEqual(season("s1"), season("s1"));
  let missed = 0, runs = 0, games = 0, outAfterOut = 0, afterOut = 0;
  for (let i = 0; i < 2000; i++) {
    const out = season(`seed${i}`);
    out.forEach((o, r) => {
      games += 1;
      missed += o ? 1 : 0;
      if (r > 0 && out[r - 1]) { afterOut += 1; outAfterOut += o ? 1 : 0; }
      if (o && (r === 0 || !out[r - 1])) runs += 1;
    });
  }
  const share = rates.startOut / (rates.startOut + 1 - rates.stayOut);
  assert.ok(Math.abs(missed / games - share) < 0.015, `missed ${missed / games}, expected ${share}`);
  assert.ok(Math.abs(outAfterOut / afterOut - rates.stayOut) < 0.03);
  assert.ok(runs < missed, "misses come in runs");
});

test("an NFL season plays the quarterback the chain says, names him on the plays and replays the same", () => {
  const data = loadSeasonData(2024, "nfl");
  const format = nflFormat(data.schedule, loadKalmanParams("nfl"), 2024);
  const teams = teamsById(loadTeams(path(2024)), loadFcsProfile(path(2024)), data.fcs);
  const config = loadConfig(2024, "nfl");
  const names = loadPlayers(2024, "nfl")!;
  const season = createSeason(format, data, "qb-season");
  playNextStage(season, format, teams, config, true, names);
  const week = season.records;
  for (const record of week) {
    assert.deepEqual(record.quarterbacks, [passerFor(teams.get(record.home)!, season.seed, record.round, config.availability), passerFor(teams.get(record.away)!, season.seed, record.round, config.availability)]);
    assert.ok(record.players![0][record.quarterbacks![0]]?.attempts > 0, `${record.quarterbacks![0]} threw for ${record.home}`);
  }
});

test("the NFL late-game rules are fitted, and college keeps its own", () => {
  assert.ok(loadConfig(2024, "nfl").lateGame);
  assert.equal(loadConfig(2024, "cfb").lateGame, undefined);
  const late = loadConfig(2024, "nfl").lateGame!;
  // going for two follows the chart: down 2 late yes, up 6 (a 7-point lead after the kick) no
  assert.ok(twoPointChance(late, -2, 4, 200) > 0.8);
  assert.ok(twoPointChance(late, 5, 4, 200) > 0.8);
  assert.ok(twoPointChance(late, 6, 4, 200) < 0.05);
  assert.ok(twoPointChance(late, 6, 1, 800) < 0.05);
  // trailing by a touchdown with a minute left, a fourth down is a go; tied in the first half of the quarter it is mostly not
  assert.ok(lateFourthShifts(late, -6, 4, 60, 3).go > 3);
  assert.ok(lateFourthShifts(late, 0, 4, 800, 3).go < 0);
});

test("a trailing NFL team kicks onside late, sometimes recovers, and never does so earlier", () => {
  const late = loadConfig(2024, "nfl").lateGame!;
  const rng = createRng("onside");
  const tries = (lead: number, quarter: number, clock: number) => Array.from({ length: 400 }, () => onsideKick(late, rng, lead, quarter, clock)).filter(Boolean).length;
  assert.ok(tries(6, 4, 60) > 200, "down 6 with a minute left, nearly always");
  assert.equal(tries(6, 3, 60), 0);
  assert.equal(tries(-3, 4, 60), 0, "the team that is ahead never kicks onside");
  assert.ok(tries(6, 4, 800) < 20);
  const outcomes = Array.from({ length: 2000 }, () => onsideOutcome(late, rng));
  const recovered = outcomes.filter((o) => o.recovered).length / outcomes.length;
  assert.ok(recovered > 0.04 && recovered < 0.16, `recovered ${recovered}`);
  assert.ok(outcomes.every((o) => o.yardsToGoal >= 1 && o.yardsToGoal <= 99));
});

test("simulated NFL games contain onside kicks, and the kicking team gets the ball back after a recovery", () => {
  const teams = loadTeams(path(2024));
  const config = loadConfig(2024, "nfl");
  let onside = 0, recovered = 0;
  for (let i = 0; i < 400; i++) {
    const { events } = simulateGame(teams[i % 32], teams[(i + 5) % 32], config, { seed: `os${i}` });
    events.forEach((e, k) => {
      if (!e.onside) return;
      onside += 1;
      assert.equal(e.type, "kickoff");
      if (e.onside === "recovered") {
        recovered += 1;
        const next = events.slice(k + 1).find((n) => n.down >= 1);
        if (next) assert.notEqual(next.offense, e.offense, "the kicking team has the ball");
      }
    });
  }
  assert.ok(onside > 20 && onside < 400, `${onside} onside kicks in 400 games`);
  assert.ok(recovered < onside);
});

test("in NFL overtime a team in range kicks on early downs only where a kick ends the game", () => {
  const late = loadConfig(2024, "nfl").lateGame!;
  assert.ok(walkOffKickChance(late, 3, 20) > walkOffKickChance(late, 1, 20), "later downs kick more");
  assert.ok(walkOffKickChance(late, 2, 20) > walkOffKickChance(late, 2, 40));
  assert.equal(walkOffKickChance(late, 2, 60), 0);
  assert.equal(walkOffKickChance(late, 4, 20), 0, "fourth down is the usual decision");
});

test("a team without a receiver loses his share of targets to a replacement, and without anyone out it plays as rated", () => {
  const team = loadTeams(path(2024))[0];
  const listed = listedReceivers(team);
  assert.ok(listed.length >= 3, "the team lists its main receivers");
  assert.equal(team.receivers!.at(-1)!.id, "replacement");
  assert.equal(withoutReceivers(team, []), team);
  assert.equal(withoutReceivers(team, ["nobody"]), team);
  const [first] = listed;
  const out = withoutReceivers(team, [first.id]);
  const replacement = team.receivers!.at(-1)!;
  for (const skill of ["completion", "passExplosive", "passGain"] as const) {
    const expected = team.offense[skill] - first.share * ((first.offense[skill] ?? 0) - (replacement.offense[skill] ?? 0));
    assert.ok(Math.abs(out.offense[skill] - expected) < 1e-9, skill);
  }
  assert.equal(out.defense, team.defense);
});

test("receivers miss games in runs at the fitted rate, the same every replay, and a season names them on the record", () => {
  const rates = loadConfig(2024, "nfl").availability!;
  const chain = rates.receivers!;
  const rounds = Array.from({ length: 18 }, (_, i) => i);
  const seasons = Array.from({ length: 400 }, (_, i) => rounds.map((r) => receiverOut(`s${i}`, "buffalo-bills", "wr1", r, chain)));
  const share = seasons.flat().filter(Boolean).length / (400 * 18);
  assert.ok(Math.abs(share - chain.startOut / (chain.startOut + 1 - chain.stayOut)) < 0.02, `share ${share}`);
  assert.deepEqual(seasons[0], rounds.map((r) => receiverOut("s0", "buffalo-bills", "wr1", r, chain)));

  const data = loadSeasonData(2024, "nfl");
  const format = nflFormat(data.schedule, loadKalmanParams("nfl"), 2024);
  const teams = teamsById(loadTeams(path(2024)), loadFcsProfile(path(2024)), data.fcs);
  const config = loadConfig(2024, "nfl");
  const season = createSeason(format, data, "rec-season");
  const records = [...Array(3).keys()].flatMap(() => playNextStage(season, format, teams, config, false));
  let named = 0;
  for (const record of records) {
    const missing = [record.home, record.away].map((id) => receiversOut(teams.get(id)!, season.seed, record.round, config.availability).map((r) => r.name));
    if (missing[0].length || missing[1].length) {
      named += 1;
      assert.deepEqual(record.receiversOut, missing);
    } else assert.equal(record.receiversOut, undefined);
  }
  assert.ok(named > 5, `${named} games with a receiver out`);
});

test("a defense without a defender loses his share of snaps to a replacement; files without lineups are untouched", () => {
  const team = loadTeams(path(2024))[0];
  const listed = listedDefenders(team);
  assert.ok(listed.length >= 5, "the team lists its main defenders");
  assert.equal(withoutDefenders(team, []), team);
  const [first] = listed;
  const out = withoutDefenders(team, [first.id]);
  const replacement = team.defenders!.at(-1)!;
  for (const skill of ["sack", "rushGain", "rushExplosive"] as const) {
    const expected = team.defense[skill] - first.share * ((first.defense[skill] ?? 0) - (replacement.defense[skill] ?? 0));
    assert.ok(Math.abs(out.defense[skill] - expected) < 1e-9, skill);
  }
  assert.equal(out.offense, team.offense);
  const old = loadTeams(path(2026))[0]; // 2026 has no participation lists yet
  assert.equal(old.defenders, undefined);
  assert.equal(withoutDefenders(old, ["x"]), old);
});

test("a season draws missing defenders from chains of their own and names them on the record", () => {
  const data = loadSeasonData(2024, "nfl");
  const format = nflFormat(data.schedule, loadKalmanParams("nfl"), 2024);
  const teams = teamsById(loadTeams(path(2024)), loadFcsProfile(path(2024)), data.fcs);
  // the shipped availability leaves defenders in (no gain in the oracle test); switch the chain on to test the plumbing
  const config = { ...loadConfig(2024, "nfl"), availability: { ...loadConfig(2024, "nfl").availability!, defenders: { startOut: 0.046, stayOut: 0.53 } } };
  assert.equal(loadConfig(2024, "nfl").availability!.defenders, undefined);
  const season = createSeason(format, data, "def-season");
  const records = [...Array(3).keys()].flatMap(() => playNextStage(season, format, teams, config, false));
  let named = 0;
  for (const record of records) {
    const absent = [record.home, record.away].map((id) => defendersOut(teams.get(id)!, season.seed, record.round, config.availability).map((d) => d.name));
    if (absent[0].length || absent[1].length) {
      named += 1;
      assert.deepEqual(record.defendersOut, absent);
    } else assert.equal(record.defendersOut, undefined);
  }
  assert.ok(named > 10, `${named} games with a defender out`);
});
