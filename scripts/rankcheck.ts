/**
 * Replays a real season's results through the AP poll model in src/season/rankings.ts
 * and compares each poll with the real AP top 25. The model sees only the results and
 * its own earlier polls, never the real polls. Needs data/ranking.json (fit_ranking.py)
 * and the cached rankings and games.
 *
 * Usage: node scripts/rankcheck.ts [year, default 2026]
 */
import { readFileSync } from "node:fs";
import { loadRankingParams, loadSeasonData } from "../src/data/season.ts";
import { apRanking } from "../src/season/rankings.ts";
import type { GameRecord, RankingRule } from "../src/season/types.ts";

const year = Number(process.argv[2] ?? 2026);
const raw = (name: string) => JSON.parse(readFileSync(new URL(`../data/raw/cfbd/${year}/${name}`, import.meta.url), "utf-8"));
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const teams: string[] = raw("teams.json").map((t: { school: string }) => slug(t.school));
const fbs = new Set(teams);
const talent = JSON.parse(readFileSync(new URL(`../data/seasons/${year}.json`, import.meta.url), "utf-8")).talent;
const id = (name: string) => (fbs.has(slug(name)) ? slug(name) : `fcs-${slug(name)}`);

const games = raw("games_regular.json")
  .filter((g: { completed: boolean; homePoints: number | null }) => g.completed && g.homePoints !== null)
  .sort((a: { week: number; startDate: string }, b: { week: number; startDate: string }) => a.week - b.week || a.startDate.localeCompare(b.startDate));
const records: (GameRecord & { week: number })[] = games.map((g: Record<string, any>) => ({
  id: String(g.id), stage: g.week >= 14 && (g.notes ?? "").endsWith("Championship") ? "championships" : `week-${g.week}`, home: id(g.homeTeam), away: id(g.awayTeam), neutral: g.neutralSite,
  conference: g.conferenceGame, score: [g.homePoints, g.awayPoints],
  winner: g.homePoints > g.awayPoints ? id(g.homeTeam) : id(g.awayTeam), round: g.week - 1, week: g.week,
}));

const real = new Map<number, string[]>();
for (const entry of raw("rankings.json")) {
  const poll = entry.polls.find((p: { poll: string }) => p.poll === "AP Top 25");
  if (entry.seasonType === "regular" && poll) real.set(entry.week, poll.ranks.sort((a: any, b: any) => a.rank - b.rank).map((r: any) => slug(r.school)));
}

const params = loadRankingParams();
const seasonData = loadSeasonData(year);
const lastFinal: string[] = seasonData.lastFinal ?? [];
const returning = seasonData.returning ?? {};
const conferences = Object.fromEntries(seasonData.alignment.conferences.flatMap((c) => c.teams.map((t) => [t, c.name])));

/** The model's polls from the real results, and how they compare with the real ones, week by week. */
function replay(rank: RankingRule) {
  const history: string[][] = [];
  const weeks = [...real.keys()].sort((a, b) => a - b).map((week) => {
    const order = rank({ records: records.filter((r) => r.week < week), teams, talent, history, lastFinal, returning, conferences });
    history.push(order);
    const [top, actual] = [order.slice(0, 25), real.get(week)!];
    const error = actual.reduce((sum, t, i) => sum + Math.abs((top.includes(t) ? top.indexOf(t) : 30) - i), 0) / 25;
    return { week, top, inTop25: actual.filter((t) => top.includes(t)).length, inTop10: actual.slice(0, 10).filter((t) => top.slice(0, 10).includes(t)).length, error };
  });
  return weeks;
}

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
const withRule = replay(apRanking(params));
const without = replay(apRanking(params, { headToHead: false }));
const noHold = replay(apRanking(params, { idleHold: false }));

const rows: string[][] = [["Poll week", "In real top 25", "In real top 10", "Rank error"]];
for (const w of withRule) rows.push([String(w.week), `${w.inTop25}/25`, `${w.inTop10}/10`, w.error.toFixed(1)]);
console.log(rows.map((r) => r.map((c, i) => (i ? c.padStart(14) : c.padEnd(10))).join("")).join("\n"));

const summary = (label: string, weeks: typeof withRule) =>
  console.log(`${label}: ${mean(weeks.map((w) => w.inTop25)).toFixed(1)} of the real top 25, ${mean(weeks.map((w) => w.inTop10)).toFixed(1)} of the top 10, rank error ${mean(weeks.map((w) => w.error)).toFixed(2)}`);
console.log();
summary("With head to head   ", withRule);
summary("Without head to head", without);
summary("Without idle hold   ", noHold);

const last = withRule.at(-1)!;
console.log(`\nWeek ${last.week}, model vs real AP:`);
real.get(last.week)!.slice(0, 15).forEach((t, i) => console.log(`${String(i + 1).padStart(2)}  ${t.padEnd(22)} ${last.top[i]}`));
