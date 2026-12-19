/**
 * Puts players on plays. The game is simulated first, with teams and no names; this pass then walks its events
 * and draws who ran, threw, caught, tackled and kicked, from a random stream of its own (the game seed plus
 * ":players"), so a game's score is the same with or without names and the same names come back on every replay.
 */
import { createRng, random, type Rng } from "../engine/rng.ts";
import type { PlayEvent, Side } from "../engine/types.ts";
import type { Actors, Entry, Player, TeamPlayers } from "./types.ts";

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
export function attributePlays(events: PlayEvent[], sides: [TeamPlayers | undefined, TeamPlayers | undefined], seed: string): Actors[] {
  const rng = createRng(`${seed}:players`);
  // a quarterback takes the snaps of the game, drawn once
  const quarterbacks: [Entry | undefined, Entry | undefined] = [undefined, undefined];
  const quarterback = (side: Side) => (quarterbacks[side] ??= sides[side] ? pick(rng, sides[side].pass) : undefined);

  return events.map((e) => {
    const offense = sides[e.offense];
    const defense = sides[e.offense === 0 ? 1 : 0];
    const actors: Actors = {};
    const scored = e.touchdown === e.offense;
    switch (e.type) {
      case "rush":
        if (offense) actors.rusher = some(pick(rng, offense.rush));
        if (defense && !scored) actors.tackler = some(pick(rng, defense.defend));
        break;
      case "pass":
        actors.passer = some(quarterback(e.offense));
        if (offense && e.result !== "interception") actors.target = some(pick(rng, offense.target));
        if (defense && e.result === "interception") {
          const backs = defense.defend.filter((d) => DEFENSIVE_BACKS.has(d[2]));
          actors.interceptor = some(pick(rng, backs.length ? backs : defense.defend));
        } else if (defense && e.result === "complete" && !scored) actors.tackler = some(pick(rng, defense.defend));
        break;
      case "sack":
        actors.passer = some(quarterback(e.offense));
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
