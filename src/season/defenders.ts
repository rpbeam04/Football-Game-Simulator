/**
 * Which defenders miss a season game (NFL, 2016 to 2025 files): a chain of each listed defender's own, drawn like the receivers' (receivers.ts)
 * from the season seed, the team and him, so a replay has the same ones missing. The defense then plays without them (engine/defenders.ts).
 */
import { listedDefenders } from "../engine/defenders.ts";
import type { Availability, Defender, Team } from "../engine/types.ts";
import { chainOut } from "./receivers.ts";

/** The team's listed defenders who miss this round; nobody for a team without defender data or a season without rates. */
export function defendersOut(team: Team, seed: string, round: number, availability?: Availability): Defender[] {
  const rates = availability?.defenders;
  return rates ? listedDefenders(team).filter((d) => chainOut(`${seed}:def:${team.id}:${d.id}`, round, rates)) : [];
}
