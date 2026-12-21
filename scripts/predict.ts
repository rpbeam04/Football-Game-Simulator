/**
 * Simulates a list of matchups for scripts/evaluate.py.
 * Usage: node scripts/predict.ts <jobs.json> <output.json>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { loadConfig, loadTeams } from "../src/data/load.ts";
import { simulateGame } from "../src/engine/game.ts";
import { quarterbackById, withQuarterback } from "../src/engine/quarterback.ts";
import { withoutDefenders } from "../src/engine/defenders.ts";
import { withoutReceivers } from "../src/engine/receivers.ts";

interface Job {
  id: number;
  teamsFile: string;
  home: string;
  away: string;
  neutralSite: boolean;
  /** who threw most for each side (nflverse ids); leave out to use the teams as rated */
  homeQb?: string;
  awayQb?: string;
  qbWeight?: number;
  /** listed receivers who did not play (nflverse ids) */
  homeOut?: string[];
  awayOut?: string[];
  receiverWeight?: number;
  /** listed defenders who did not play */
  homeAbsent?: string[];
  awayAbsent?: string[];
  defenderWeight?: number;
}

const [jobsFile, outputFile] = process.argv.slice(2);
const { season, jobs, simulations }: { season: number; jobs: Job[]; simulations: number } = JSON.parse(
  readFileSync(jobsFile, "utf-8"),
);
const config = loadConfig(season, process.env.LEAGUE === "nfl" ? "nfl" : "cfb"); // LEAGUE=nfl: the NFL files
const files = new Map<string, ReturnType<typeof loadTeams>>();

const results = jobs.map((job) => {
  if (!files.has(job.teamsFile)) files.set(job.teamsFile, loadTeams(job.teamsFile));
  const teams = files.get(job.teamsFile)!;
  const rated = (name: string, id?: string, out: string[] = [], absent: string[] = []) => {
    const team = teams.find((t) => t.name === name)!;
    const played = withoutReceivers(id ? withQuarterback(team, quarterbackById(team, id), job.qbWeight) : team, out, job.receiverWeight);
    return withoutDefenders(played, absent, job.defenderWeight);
  };
  const home = rated(job.home, job.homeQb, job.homeOut, job.homeAbsent);
  const away = rated(job.away, job.awayQb, job.awayOut, job.awayAbsent);

  let sum = 0;
  let squares = 0;
  let wins = 0;
  for (let i = 0; i < simulations; i++) {
    const { game } = simulateGame(home, away, config, { seed: `${job.id}:${i}`, neutralSite: job.neutralSite });
    const margin = game.score[0] - game.score[1];
    sum += margin;
    squares += margin * margin;
    if (margin > 0) wins += 1;
  }
  const mean = sum / simulations;
  return { id: job.id, mean, sd: Math.sqrt(squares / simulations - mean * mean), homeWin: wins / simulations };
});

writeFileSync(outputFile, JSON.stringify(results));
