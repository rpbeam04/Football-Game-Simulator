/**
 * Real and simulated games reduced to one form, so that season.ts and shape.ts
 * measure both with exactly the same definitions. Kneel-downs, spikes, kickoffs
 * and tries are left out on both sides. Penalties are the five the engine knows.
 */
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { PlayEvent } from "../src/engine/types.ts";

export type DriveResult =
  | "touchdown" | "fieldGoal" | "missedKick" | "punt" | "turnover" | "downs" | "safety" | "clock";

export interface Snap {
  /** 0 = home, 1 = away */
  side: 0 | 1;
  period: number;
  clock: number;
  down: number;
  distance: number;
  yardsToGoal: number;
  /** offense's lead before the snap */
  lead: number;
  kind: "run" | "complete" | "incomplete" | "interception" | "sack" | "punt" | "fieldGoal";
  yards: number;
  fumbleLost: boolean;
  /** scored by the offense */
  touchdown: boolean;
  /** set when this snap, by itself, ends the drive */
  ends: DriveResult | null;
}

export interface Game {
  snaps: Snap[];
  /** [home, away] */
  points: [number, number];
  halftime: [number, number];
  penalties: { side: 0 | 1; yards: number; replacedPlay?: boolean }[];
}

export interface RealGame {
  home: string;
  away: string;
  neutral: boolean;
  game: Game;
}

/** Played FBS-vs-FBS games that have play-by-play. */
export function realGames(year: number | string): RealGame[] {
  const raw = new URL(`../data/raw/cfbd/${year}/`, import.meta.url);
  const read = (name: string) => JSON.parse(readFileSync(new URL(name, raw), "utf-8"));

  const fbs = new Set(read("teams.json").map((t: any) => t.school));
  const info = new Map<number, any>(
    ["regular", "postseason"].flatMap((k) => read(`games_${k}.json`)).map((g: any) => [g.id, g]),
  );
  const plays = new Map<number, any[]>();
  for (const file of readdirSync(fileURLToPath(raw)).filter((f) => f.startsWith("plays_"))) {
    for (const play of read(file)) {
      if (!plays.has(play.gameId)) plays.set(play.gameId, []);
      plays.get(play.gameId)!.push(play);
    }
  }
  if (!plays.size) throw new Error(`No play-by-play for ${year}. Run cfbd_fetch.py with --weeks first.`);

  const games: RealGame[] = [];
  for (const [id, list] of plays) {
    const g = info.get(id);
    if (!g || g.homePoints == null || !fbs.has(g.homeTeam) || !fbs.has(g.awayTeam)) continue;
    list.sort((a, b) => a.driveNumber - b.driveNumber || a.playNumber - b.playNumber);
    const flags = list.map((_, i) => realPenalty(list, i, g.homeTeam));
    const snaps = list
      .map((p, i) => (flags[i]?.replacedPlay ? null : realSnap(p, g.homeTeam)))
      .filter((s): s is Snap => s !== null);
    const penalties = flags.filter((f) => f !== null);
    const half = (line: number[] | null) => (line ?? []).slice(0, 2).reduce((a, b) => a + b, 0);
    games.push({
      home: g.homeTeam,
      away: g.awayTeam,
      neutral: Boolean(g.neutralSite),
      game: { snaps, penalties, points: [g.homePoints, g.awayPoints], halftime: [half(g.homeLineScores), half(g.awayLineScores)] },
    });
  }
  return games;
}

const PERSONAL_FOUL = /personal foul|unnecessary roughness|roughing|face ?mask|targeting|horse ?collar|late hit/;

/** Must match own_yards() in scripts/playdata.py. */
function ownYards(p: any): number {
  const text = (p.playText ?? "").toLowerCase();
  if (p.playType !== "Penalty" && text.includes("penalty,")) {
    const found = text.split("penalty,")[0].match(/for (no gain|(a loss of )?(\d+) y)/);
    if (found) return found[1] === "no gain" ? 0 : found[2] ? -Number(found[3]) : Number(found[3]);
  }
  return p.yardsGained;
}

/** Must match mark_penalties() in scripts/playdata.py. */
function realPenalty(list: any[], i: number, home: string): Game["penalties"][number] | null {
  const p = list[i];
  const text = (p.playText ?? "").toLowerCase();
  if (/^(Kickoff|Punt|Field Goal)/.test(p.playType) || /kickoff|punt/.test(text)) return null;
  const part = text
    .split("penalty")
    .slice(1)
    .find(
      (t: string) =>
        !/declined|offset/.test(t) && (/false start|offside|holding|pass interference/.test(t) || PERSONAL_FOUL.test(t)),
    );
  if (!part) return null;

  const after = list
    .slice(i + 1)
    .find((q) => q.offense === p.offense && q.down >= 1 && q.down <= 4 && q.playType !== "Timeout" && q.period > 2 === p.period > 2);
  const moved: number | null = after ? after.yardsToGoal - p.yardsToGoal : null;
  const offense = p.offense === home ? 0 : 1;
  const other = offense === 0 ? 1 : 0;

  let onDefense: boolean;
  let yards: number;
  if (part.includes("false start")) [onDefense, yards] = [false, 5];
  else if (part.includes("offside")) [onDefense, yards] = [true, 5];
  else if (part.includes("holding")) {
    const defensive = !part.includes("offensive") && after?.down === 1 && moved! < 0;
    if (part.includes("defensive") || defensive) return null;
    [onDefense, yards] = [false, 10];
  } else if (part.includes("pass interference")) {
    onDefense = part.includes("defensive") || (!part.includes("offensive") && (moved === null || moved < 0));
    yards = 15;
  } else if (p.playType !== "Penalty") {
    // added to a play that stands
    if (!after || after.driveNumber !== p.driveNumber) return null;
    const onThem = after.yardsToGoal < p.yardsToGoal - ownYards(p);
    return { side: onThem ? other : offense, yards: 15 };
  } else {
    [onDefense, yards] = [moved === null || moved < 0, 15];
  }
  // the spot of the next snap is the truest yardage (half the distance, spot fouls)
  if (moved !== null && (onDefense ? moved < 0 : moved > 0)) yards = Math.min(Math.abs(moved), 15);

  return { side: onDefense ? other : offense, yards, replacedPlay: true };
}

function realSnap(p: any, home: string): Snap | null {
  const type: string = p.playType;
  const text = (p.playText ?? "").toLowerCase();
  if (["kneel", "spike", "team rush", "team run"].some((word) => text.includes(word))) return null;

  const kind: Snap["kind"] | null =
    /^(Punt|Blocked Punt)/.test(type) ? "punt"
    : /Field Goal/.test(type) ? "fieldGoal"
    : /^Fumble/.test(type) ? (text.includes("sacked") ? "sack" : text.includes("pass complete") ? "complete" : "run")
    : /^(Rush|Safety)/.test(type) ? "run"
    : /^(Pass Reception|Passing Touchdown)/.test(type) ? "complete"
    : type === "Pass Incompletion" ? "incomplete"
    : /Interception/.test(type) ? "interception"
    : type === "Sack" ? "sack"
    : null;
  if (!kind) return null;

  const fumbleLost = type === "Fumble Recovery (Opponent)" || type === "Fumble Return Touchdown";
  const touchdown = /^(Rushing|Passing) Touchdown/.test(type);
  const ends: DriveResult | null =
    touchdown ? "touchdown"
    : kind === "punt" ? "punt"
    : kind === "fieldGoal" ? (type === "Field Goal Good" ? "fieldGoal" : "missedKick")
    : kind === "interception" || fumbleLost ? "turnover"
    : type === "Safety" ? "safety"
    : null;

  return {
    side: p.offense === home ? 0 : 1,
    period: p.period,
    clock: p.clock.minutes * 60 + p.clock.seconds,
    down: p.down,
    distance: p.distance,
    yardsToGoal: p.yardsToGoal,
    lead: p.offenseScore - p.defenseScore,
    kind,
    yards: ownYards(p),
    fumbleLost,
    touchdown,
    ends,
  };
}

export function simulatedGame(events: PlayEvent[], points: [number, number]): Game {
  const snaps: Snap[] = [];
  let score = [0, 0];
  let halftime: [number, number] = [0, 0];
  const penalties: Game["penalties"] = [];
  for (const e of events) {
    if (e.penalty) penalties.push({ side: e.penalty.on, yards: e.penalty.yards });
    const before = score;
    score = e.score;
    if (e.quarter <= 2) halftime = [e.score[0], e.score[1]];

    const kind: Snap["kind"] | null =
      e.type === "rush" ? "run"
      : e.type === "sack" ? "sack"
      : e.type === "punt" ? "punt"
      : e.type === "fieldGoal" ? "fieldGoal"
      : e.type !== "pass" ? null
      : e.result === "interception" ? "interception"
      : e.result === "incomplete" ? "incomplete"
      : "complete";
    if (!kind) continue;

    const fumbleLost = e.result === "fumble";
    const touchdown = e.touchdown === e.offense && kind !== "punt";
    const ends: DriveResult | null =
      touchdown ? "touchdown"
      : kind === "punt" ? "punt"
      : kind === "fieldGoal" ? (e.result === "good" ? "fieldGoal" : "missedKick")
      : kind === "interception" || fumbleLost ? "turnover"
      : e.safety ? "safety"
      : null;

    snaps.push({
      side: e.offense,
      period: e.quarter,
      clock: e.clock,
      down: e.down,
      distance: e.distance,
      yardsToGoal: e.yardsToGoal,
      lead: before[e.offense] - before[e.offense === 0 ? 1 : 0],
      kind,
      yards: e.yards,
      fumbleLost,
      touchdown,
      ends,
    });
  }
  return { snaps, points, halftime, penalties };
}

/** A drive is an unbroken run of one team's snaps within a half (overtime excluded). */
export function drives(game: Game) {
  const list: { side: number; snaps: Snap[]; result: DriveResult }[] = [];
  let current: Snap[] = [];
  const finish = () => {
    if (!current.length) return;
    const last = current[current.length - 1];
    const result = last.ends ?? (last.down === 4 ? "downs" : "clock");
    list.push({ side: last.side, snaps: current, result });
    current = [];
  };
  for (const snap of game.snaps) {
    if (snap.period > 4) continue;
    const previous = current[current.length - 1];
    if (previous && (previous.side !== snap.side || previous.period <= 2 !== snap.period <= 2 || previous.ends)) finish();
    current.push(snap);
  }
  finish();
  return list;
}
