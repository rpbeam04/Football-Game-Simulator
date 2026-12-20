/**
 * Who is playing quarterback. A team's ratings describe its usual mix of passers (weighted by the dropbacks each took);
 * playing one of them instead moves the pass skills by how far he is from that mix. Pure: the caller picks the passer.
 */
import { SKILLS, type Quarterback, type Ratings, type Team } from "./types.ts";

/** The dropback-weighted mean of the team's listed passers; the replacement entry (0 plays) does not count. */
function usualMix(team: Team): Partial<Ratings> {
  const passers = team.quarterbacks ?? [];
  const total = passers.reduce((sum, q) => sum + q.plays, 0);
  const mean: Partial<Ratings> = {};
  if (total === 0) return mean;
  for (const skill of SKILLS) {
    mean[skill] = passers.reduce((sum, q) => sum + (q.offense[skill] ?? 0) * q.plays, 0) / total;
  }
  return mean;
}

/**
 * The team as it plays with this passer. A team without passer data is returned as it is. `weight` scales how far he moves the
 * team from its usual mix (1 = the fitted ratings).
 */
export function withQuarterback(team: Team, passer: Quarterback | undefined, weight = 1): Team {
  if (!passer || !team.quarterbacks?.length) return team;
  const mean = usualMix(team);
  const offense = { ...team.offense };
  for (const skill of SKILLS) {
    const own = passer.offense[skill];
    if (own !== undefined) offense[skill] += weight * (own - (mean[skill] ?? 0));
  }
  return { ...team, offense };
}

/** The team's list always ends with a league-average replacement, who stands in for any passer not listed. */
export const REPLACEMENT = "replacement";

/** The passer with this id, or the replacement when he is not listed. */
export function quarterbackById(team: Team, id: string): Quarterback | undefined {
  const passers = team.quarterbacks ?? [];
  return passers.find((q) => q.id === id) ?? passers.find((q) => q.id === REPLACEMENT);
}

/** The passer with this name, if the team lists him. */
export const quarterbackNamed = (team: Team, name: string): Quarterback | undefined => team.quarterbacks?.find((q) => q.name === name);

/** The passer who steps in when the first choice cannot play: the second on the list, which is the replacement if he is the only one. */
export function backupQuarterback(team: Team): Quarterback | undefined {
  return team.quarterbacks?.[1];
}
