/** Terminal front end. All simulation logic lives in ../engine. */
import { parseArgs } from "node:util";
import { findTeam, leagueOf, loadConfig, loadFcsProfile, loadTeams, seasonOf } from "../data/load.ts";
import { loadBroadcast, loadKalmanParams, loadPlayers, loadRankingParams, loadSeasonData } from "../data/season.ts";
import { boxScore } from "../engine/boxScore.ts";
import { simulateGame } from "../engine/game.ts";
import { simulateSeries } from "../engine/series.ts";
import { SKILLS, type Ratings, type Team } from "../engine/types.ts";
import { realFormat2026 } from "../season/format.ts";
import { nflFormat } from "../season/nflFormat.ts";
import { POSTSEASONS, type PostseasonKey } from "../season/postseason.ts";
import { createSeason, simulateSeason } from "../season/season.ts";
import { teamsById } from "../season/teams.ts";
import { seasonReport } from "./seasonReport.ts";
import { periodName } from "../text/describe.ts";
import { attributePlays } from "../players/attribute.ts";
import { playerBox } from "../players/box.ts";
import { lineScore, playByPlay, playerStatTables, scoringSummary, statTable, table } from "./format.ts";

const HELP = `Usage (away team first, like "AWAY at HOME"):
  npm run sim      -- <away> <home> [--seed N] [--pbp] [--neutral]   one game
  npm run batch    -- <away> <home> [-n 1000] [--seed N] [--neutral] many games, averaged
  npm run matrix   -- [-n 200]                                       every team vs every team
  npm run validate -- [-n 4000]                                      sim averages vs real FBS
  npm run playseason -- [--seed N] --teams data/teams/fbs-2026.json   a whole season and playoff
  npm run teams
Add --teams <file.json> to use another team file, e.g. --teams data/teams/fbs-2026.json
Add --postseason bcs|cfp4|cfp8|cfp12|cfp24 to a season run for another playoff format (default cfp12)`;

const { values: flags, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    seed: { type: "string" },
    pbp: { type: "boolean" },
    neutral: { type: "boolean" },
    teams: { type: "string" },
    games: { type: "string", short: "n" },
    postseason: { type: "string" },
  },
});

const [command, ...names] = positionals;
const config = loadConfig(seasonOf(flags.teams), leagueOf(flags.teams));
const seed = flags.seed ?? String(Math.floor(Math.random() * 1e9));

function count(fallback: number): number {
  const games = Number(flags.games ?? fallback);
  if (!Number.isInteger(games) || games < 1) throw new Error("-n must be a positive whole number");
  return games;
}

function matchup(teams: Team[]): [Team, Team] {
  if (names.length !== 2) throw new Error(HELP);
  const [away, home] = names.map((name) => findTeam(teams, name));
  return [home, away];
}

function playOne(teams: Team[]): void {
  const [home, away] = matchup(teams);
  const { game, events } = simulateGame(home, away, config, { seed, neutralSite: flags.neutral });
  const stats = boxScore(events);
  const names = loadPlayers(seasonOf(flags.teams));
  const actors = names ? attributePlays(events, [names.teams[home.id], names.teams[away.id]], seed) : undefined;
  console.log(`\n${away.name} ${flags.neutral ? "vs" : "at"} ${home.name}  (seed ${seed})\n`);
  if (flags.pbp) console.log(playByPlay(game.teams, events, actors) + "\n");
  else console.log(scoringSummary(game.teams, events, actors) + "\n");
  console.log(`FINAL${game.quarter > 4 ? ` (${periodName(game.quarter)})` : ""}`);
  console.log(lineScore(game.teams, stats) + "\n");
  console.log(statTable(game.teams, stats));
  if (actors) console.log("\n" + playerStatTables(game.teams, playerBox(events, actors)));
}

function playMany(teams: Team[]): void {
  const [home, away] = matchup(teams);
  const games = count(1000);
  const result = simulateSeries(home, away, config, games, { seed, neutralSite: flags.neutral });
  const percent = (wins: number) => `${((100 * wins) / games).toFixed(1)}%`;
  console.log(`\n${away.name} ${flags.neutral ? "vs" : "at"} ${home.name}: ${games} games (seed ${seed})`);
  console.log(`Win probability: ${away.abbr} ${percent(result.wins[1])}, ${home.abbr} ${percent(result.wins[0])}`);
  console.log(`Overtime games: ${percent(result.overtimeGames)}\n`);
  console.log(statTable([home, away], result.average, 1));
}

/** Each cell is the row team's win % against the column team on a neutral field. */
function matrix(teams: Team[]): void {
  const games = count(200);
  const wins = teams.map(() => teams.map(() => 0));
  const margins = teams.map(() => 0);
  for (let i = 0; i < teams.length; i++) {
    for (let j = i + 1; j < teams.length; j++) {
      const r = simulateSeries(teams[i], teams[j], config, games, { seed: `${seed}:${i}:${j}`, neutralSite: true });
      wins[i][j] = Math.round((100 * r.wins[0]) / games);
      wins[j][i] = Math.round((100 * r.wins[1]) / games);
      const margin = r.average[0].points - r.average[1].points;
      margins[i] += margin / (teams.length - 1);
      margins[j] -= margin / (teams.length - 1);
    }
  }
  const header = ["Win % (row beats column)", ...teams.map((t) => t.abbr), "Avg margin"];
  const rows = teams.map((t, i) => [t.name, ...wins[i].map((w, j) => (i === j ? "-" : w)), margins[i].toFixed(1)]);
  console.log(`\nNeutral field, ${games} games per pairing (seed ${seed})\n`);
  console.log(table([header, ...rows]));
}

/** The real schedule and alignment, simulated start to finish. */
function playSeason(): void {
  const year = seasonOf(flags.teams);
  const league = leagueOf(flags.teams);
  const data = loadSeasonData(year, league);
  const key = (flags.postseason ?? "cfp12") as PostseasonKey;
  if (league === "cfb" && !POSTSEASONS.some(([k]) => k === key)) throw new Error(`--postseason is one of ${POSTSEASONS.map(([k]) => k).join(", ")}`);
  const format = league === "nfl" ? nflFormat(data.schedule, loadKalmanParams("nfl"), year, loadBroadcast()) : realFormat2026(data.schedule, loadRankingParams(), loadKalmanParams(), key, year);
  const teams = teamsById(loadTeams(flags.teams), loadFcsProfile(flags.teams), data.fcs);
  const season = simulateSeason(createSeason(format, data, seed), format, teams, config, true, loadPlayers(year, league));
  console.log(`\n${year} season (seed ${seed})\n\n${seasonReport(season, format, teams)}`);
}

/** Two perfectly average teams should look like the real league. */
function validate(): void {
  const zero = Object.fromEntries(SKILLS.map((skill) => [skill, 0])) as Ratings;
  const average: Team = {
    id: "average", name: "Average", abbr: "AVG", conference: "", color: "", altColor: "",
    tendencies: { passRate: config.league.rates.pass, pace: 0, aggression: 0 },
    offense: zero,
    defense: zero,
    specialTeams: { kicking: 0, range: 0, punting: 0 },
    discipline: { offense: 0, defense: 0 },
    homeField: 1,
  };
  const games = count(4000);
  const result = simulateSeries(average, average, config, games, { seed, neutralSite: true });
  const [a, b] = result.average;
  const sim: Record<string, number> = {
    points: (a.points + b.points) / 2,
    plays: (a.plays + b.plays) / 2,
    rushAttempts: (a.rushAttempts + b.rushAttempts) / 2,
    rushYards: (a.rushYards + b.rushYards) / 2,
    passAttempts: (a.passAttempts + b.passAttempts) / 2,
    passYards: (a.passYards + b.passYards) / 2,
    sacks: (a.sacks + b.sacks) / 2,
    turnovers: (a.turnovers + b.turnovers) / 2,
    punts: (a.punts + b.punts) / 2,
    fieldGoalsMade: (a.fieldGoalsMade + b.fieldGoalsMade) / 2,
  };
  const rows = Object.entries(config.league.targetsPerTeamGame).map(([key, real]) => [
    key,
    real,
    sim[key].toFixed(2),
    `${sim[key] >= real ? "+" : ""}${((100 * (sim[key] - real)) / real).toFixed(1)}%`,
  ]);
  console.log(`\nPer team per game, ${games} simulated games between average teams\n`);
  console.log(table([["", "Real", "Sim", "Diff"], ...rows]));
}

try {
  const teams = loadTeams(flags.teams);
  if (command === "sim") playOne(teams);
  else if (command === "batch") playMany(teams);
  else if (command === "matrix") matrix(teams);
  else if (command === "validate") validate();
  else if (command === "season") playSeason();
  else if (command === "teams") {
    console.log(table([["id", "abbr", "name", "style"], ...teams.map((t) => [t.id, t.abbr, t.name, t.style ?? t.conference])]));
  } else console.log(HELP);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
