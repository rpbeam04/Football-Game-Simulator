/**
 * Which receivers miss a season game (NFL). Each of a team's listed receivers has a chain of his own (like the quarterback's in
 * quarterbacks.ts) that depends only on the season seed, the team and him, so every replay of a game has the same ones missing.
 * The team then plays without them (engine/receivers.ts) and the names are kept so the play-by-play does not use them.
 */
import { createRng, random } from "../engine/rng.ts";
import { listedReceivers } from "../engine/receivers.ts";
import type { Availability, Receiver, Team } from "../engine/types.ts";

/** Whether a player's chain (its random stream is named by `key`) has him out this round (counting from 0): it starts at its long-run rate and steps once a round. */
export function chainOut(key: string, round: number, rates: { startOut: number; stayOut: number }): boolean {
  const rng = createRng(key);
  let out = random(rng) < rates.startOut / (rates.startOut + 1 - rates.stayOut);
  for (let i = 0; i < round; i++) out = random(rng) < (out ? rates.stayOut : rates.startOut);
  return out;
}

/** Whether this receiver misses the round. */
export const receiverOut = (seed: string, teamId: string, receiverId: string, round: number, rates: { startOut: number; stayOut: number }): boolean =>
  chainOut(`${seed}:rec:${teamId}:${receiverId}`, round, rates);

/** The team's listed receivers who miss this round; nobody for a team without receiver data or a season without rates. */
export function receiversOut(team: Team, seed: string, round: number, availability?: Availability): Receiver[] {
  const rates = availability?.receivers;
  return rates ? listedReceivers(team).filter((r) => receiverOut(seed, team.id, r.id, round, rates)) : [];
}
