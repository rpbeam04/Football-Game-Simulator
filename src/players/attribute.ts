/**
 * Puts players on plays. The game is simulated first, with teams and no names; this pass then walks its events
 * and draws who ran, threw, caught, tackled and kicked, from a random stream of its own (the game seed plus
 * ":players"), so a game's score is the same with or without names and the same names come back on every replay.
 */
import { createRng, random, type Rng } from "../engine/rng.ts";
import type { PlayEvent, Side } from "../engine/types.ts";
import type { Actors, Entry, Player, TeamPlayers } from "./types.ts";

/** Chance a starting quarterback does not play the game (hurt, out or in a platoon). Chosen so the simulated share of passes by non-starters matches the median team of 2026 (7.8%); no injury data is used yet. */
export const QB_OUT = 0.055;
/** The starter sits for the rest of a game once his team leads by this much: 21 in the fourth quarter, 35 in the third. */
const BLOWOUT: Record<number, number> = { 3: 35, 4: 21 };

/** Starters play the games that decide titles: a conference championship or a playoff game never has him sit out (blowouts still rest him). */
export const starterMayMiss = (stage?: string): boolean => !stage || !(stage === "championships" || stage.startsWith("cfp-"));

const DEFENSIVE_BACKS = new Set(["DB", "S", "CB"]);

const asPlayer = ([name, jersey, position]: Entry): Player => ({ name, jersey, position });

/** An entry drawn in proportion to its weight, or nothing for an empty list. */
function pick(rng: Rng, entries: Entry[], weight: (e: Entry) => number = (e) => e[3]): Entry | undefined {
  const total = entries.reduce((sum, e) => sum + weight(e), 0);
  if (!(total > 0)) return undefined;
  let draw = random(rng) * total;
  for (const entry of entries) {
    draw -= weight(entry);
    if (draw < 0) return entry;
  }
  return entries.at(-1);
}

const some = (entry: Entry | undefined): Player | undefined => (entry ? asPlayer(entry) : undefined);

/** One Actors per event, in order. A side with no player data gets empty ones. */
export function attributePlays(events: PlayEvent[], sides: [TeamPlayers | undefined, TeamPlayers | undefined], seed: string, mayMiss = true, chosen?: [string | undefined, string | undefined], unavailable?: [string[], string[]]): Actors[] {
  const rng = createRng(`${seed}:players`);
  // The starter (most pass usage) plays, unless he is out for the game or his team has the game won; then the
  // backups share the snaps in proportion to their usage. Whether he is out is drawn once per game for each team.
  const drawn = [random(rng) < QB_OUT, random(rng) < QB_OUT]; // always drawn, so the rest of the stream does not depend on the stage
  // a quarterback named by the season (who the simulation played) is the starter, and nobody is out: the season decided that
  const out = mayMiss ? drawn.map((d, side) => d && !chosen?.[side]) : [false, false];
  const backups: [Entry | undefined, Entry | undefined] = [undefined, undefined];
  // receivers and defenders the season has out (names) are not on the plays; if that would leave nobody, the list stays as it is
  const available = (side: Side, entries: Entry[]) => {
    const kept = entries.filter((e) => !unavailable?.[side].includes(e[0]));
    return kept.length ? kept : entries;
  };
  const quarterback = (side: Side, e: PlayEvent) => {
    const passers = sides[side]?.pass ?? [];
    const named = chosen?.[side];
    const starter = named
      ? (passers.find((p) => p[0] === named) ?? [named, null, "QB", 1])
      : passers.reduce<Entry | undefined>((best, p) => (!best || p[3] > best[3] ? p : best), undefined);
    const lead = e.score[side] - e.score[side === 0 ? 1 : 0];
    if (!starter || passers.length < 2 || !(out[side] || lead >= (BLOWOUT[Math.min(e.quarter, 4)] ?? Infinity))) return starter;
    return (backups[side] ??= pick(rng, passers.filter((p) => p !== starter)));
  };
  return events.map((e) => {
    const offense = sides[e.offense];
    const defense = sides[e.offense === 0 ? 1 : 0] && { ...sides[e.offense === 0 ? 1 : 0]!, defend: available(e.offense === 0 ? 1 : 0, sides[e.offense === 0 ? 1 : 0]!.defend) };
    const actors: Actors = {};
    const scored = e.touchdown === e.offense;
    switch (e.type) {
      case "rush":
        if (offense) {
          // a quarterback who is not in the game does not carry the ball
          const playing = quarterback(e.offense, e);
          actors.rusher = some(pick(rng, available(e.offense, offense.rush).filter((r) => r[2] !== "QB" || r[0] === playing?.[0])));
        }
        if (defense && !scored) actors.tackler = some(pick(rng, defense.defend));
        break;
      case "pass":
        actors.passer = some(quarterback(e.offense, e));
        if (offense && e.result !== "interception") actors.target = some(pick(rng, available(e.offense, offense.target)));
        if (defense && e.result === "interception") {
          const backs = defense.defend.filter((d) => DEFENSIVE_BACKS.has(d[2]));
          actors.interceptor = some(pick(rng, backs.length ? backs : defense.defend));
        } else if (defense && e.result === "complete" && !scored) actors.tackler = some(pick(rng, defense.defend));
        break;
      case "sack":
        actors.passer = some(quarterback(e.offense, e));
        if (defense) actors.sacker = some(pick(rng, defense.defend, (d) => d[4] ?? 0) ?? pick(rng, defense.defend));
        break;
      case "punt":
        if (offense?.punter) actors.kicker = { name: offense.punter[0], jersey: offense.punter[1], position: "P" };
        break;
      case "fieldGoal":
      case "extraPoint":
        if (offense?.kicker) actors.kicker = { name: offense.kicker[0], jersey: offense.kicker[1], position: "PK" };
        break;
      case "kickoff": {
        const kicking = defense?.kicker; // the receiving team has the ball; the other side kicks
        if (kicking) actors.kicker = { name: kicking[0], jersey: kicking[1], position: "PK" };
        break;
      }
    }
    return actors;
  });
}

/** "J. Daniels", or "D. Phillips Jr." */
export function shortName(name: string): string {
  const [first, ...rest] = name.split(" ");
  return rest.length ? `${first[0]}. ${rest.join(" ")}` : name;
}
