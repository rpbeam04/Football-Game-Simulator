/**
 * Who is catching the passes. A team's ratings describe its usual mix of targets; each listed receiver carries the share of the
 * team's targets he took and his own z-scores (like the passers of quarterback.ts). When some are out, their targets go to a
 * league-average replacement, so the team moves by share x (his rating - the replacement's) for each one. Pure: the caller says who is out.
 */
import { SKILLS, type Receiver, type Team } from "./types.ts";

export const REPLACEMENT_RECEIVER = "replacement";

/** The team without these receivers (ids). A team that does not list any of them is returned as it is. `weight` scales the effect (1 = fitted). */
export function withoutReceivers(team: Team, outIds: string[], weight = 1): Team {
  const listed = team.receivers ?? [];
  const replacement = listed.find((r) => r.id === REPLACEMENT_RECEIVER);
  const out = listed.filter((r) => outIds.includes(r.id));
  if (!replacement || out.length === 0) return team;
  const offense = { ...team.offense };
  for (const skill of SKILLS) {
    for (const r of out) offense[skill] -= weight * r.share * ((r.offense[skill] ?? 0) - (replacement.offense[skill] ?? 0));
  }
  return { ...team, offense };
}

/** The receivers a team lists by name, most targeted first (the replacement is left out). */
export const listedReceivers = (team: Team): Receiver[] => (team.receivers ?? []).filter((r) => r.id !== REPLACEMENT_RECEIVER);
