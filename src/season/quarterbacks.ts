/**
 * Who plays quarterback in a season game. Each team's first-choice passer misses games in runs (injury, a lost job), drawn
 * from a chain of its own that depends only on the season seed and the team, so every replay of a game has the same passers.
 * The team then plays with whoever is in (engine/quarterback.ts), and the names go on the plays.
 */
import { backupQuarterback, quarterbackNamed, withQuarterback } from "../engine/quarterback.ts";
import { createRng, random } from "../engine/rng.ts";
import type { Availability, Team } from "../engine/types.ts";

/** Whether the first-choice passer misses this round (counting from 0): the chain starts at its long-run rate and steps once a round. */
export function quarterbackOut(seed: string, teamId: string, round: number, rates: Availability): boolean {
  const rng = createRng(`${seed}:qb:${teamId}`);
  let out = random(rng) < rates.startOut / (rates.startOut + 1 - rates.stayOut);
  for (let i = 0; i < round; i++) out = random(rng) < (out ? rates.stayOut : rates.startOut);
  return out;
}

/** The team with the passer of this name in; a team that does not list him (or has no passers) is returned as it is. */
export function withPasserNamed(team: Team, name: string | undefined): Team {
  return name ? withQuarterback(team, quarterbackNamed(team, name)) : team;
}

/** Who plays quarterback for the team this round: its first choice, or the next passer when he is out. Nobody for a team without passer data. */
export function passerFor(team: Team, seed: string, round: number, rates?: Availability): string | undefined {
  const first = team.quarterbacks?.[0];
  if (!first || !rates) return undefined;
  return quarterbackOut(seed, team.id, round, rates) ? (backupQuarterback(team) ?? first).name : first.name;
}
