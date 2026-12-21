/**
 * Who is on the field on defense. A team's defense ratings describe its usual lineup; each listed defender carries the share of
 * the team's snaps he plays and his own z-scores (positive = good for the defense). When some are out, their snaps go to a
 * league-average replacement, so the defense moves by share x (his rating - the replacement's) for each one. Pure: the caller says who is out.
 */
import { SKILLS, type Defender, type Team } from "./types.ts";

export const REPLACEMENT_DEFENDER = "replacement";

/** The team without these defenders (ids). A team that does not list any of them is returned as it is. `weight` scales the effect (1 = fitted). */
export function withoutDefenders(team: Team, outIds: string[], weight = 1): Team {
  const listed = team.defenders ?? [];
  const replacement = listed.find((d) => d.id === REPLACEMENT_DEFENDER);
  const out = listed.filter((d) => outIds.includes(d.id));
  if (!replacement || out.length === 0) return team;
  const defense = { ...team.defense };
  for (const skill of SKILLS) {
    for (const d of out) defense[skill] -= weight * d.share * ((d.defense[skill] ?? 0) - (replacement.defense[skill] ?? 0));
  }
  return { ...team, defense };
}

/** The defenders a team lists by name, most used first (the replacement is left out). */
export const listedDefenders = (team: Team): Defender[] => (team.defenders ?? []).filter((d) => d.id !== REPLACEMENT_DEFENDER);
