/** Which NFL overtime and try rules were in force in a season. Pure, so the web page can use it too. */
import type { Rules } from "../engine/types.ts";

export interface RulesEra {
  from: number;
  regular?: Rules;
  playoff?: Rules;
}

/** The eras of data/nfl/rules.json, each listing only what changed; the latest era starting by `season` wins. */
export function rulesInForce(eras: RulesEra[], season: number): { regular: Rules; playoff: Rules } {
  const current: Partial<{ regular: Rules; playoff: Rules }> = {};
  for (const era of eras) if (era.from <= season) Object.assign(current, { regular: era.regular ?? current.regular, playoff: era.playoff ?? current.playoff });
  return current as { regular: Rules; playoff: Rules };
}
