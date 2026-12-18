/**
 * False starts, offside, offensive holding, pass interference and personal fouls.
 * Rates count only accepted penalties. Most take the place of the play; a
 * personal foul can also be added to a play that stands.
 */
import { adjust, quantile } from "./math.ts";
import { random } from "./rng.ts";
import type { Call } from "./playcall.ts";
import type { Config, GameState, PenaltyName } from "./types.ts";

export interface Flag {
  name: PenaltyName;
  onDefense: boolean;
  /** after any half-the-distance adjustment */
  yards: number;
}

const DEFENSIVE: PenaltyName[] = ["offside", "defensiveInterference", "defensivePersonalFoul"];
const FIXED_YARDS = {
  falseStart: 5,
  offside: 5,
  holding: 10,
  offensiveInterference: 15,
  defensivePersonalFoul: 15,
  offensivePersonalFoul: 15,
};

/** The league rate for this snap, moved by how often the team that would commit it draws flags. */
function rateOf(game: GameState, config: Config, name: PenaltyName, [home, away]: [number, number]): number {
  const league = game.neutralSite ? (home + away) / 2 : game.possession === 0 ? home : away;
  const offense = !DEFENSIVE.includes(name);
  const team = game.teams[offense ? game.possession : 1 - game.possession];
  const discipline = offense ? team.discipline.offense : team.discipline.defense;
  return adjust(league, -config.league.scale.discipline * discipline);
}

/** One draw decides between penalties that happen at the same moment. */
function oneOf<Name extends PenaltyName>(
  game: GameState,
  config: Config,
  rates: Record<Name, [number, number]>,
  names: Name[],
) {
  let roll = random(game.rng);
  return names.find((name) => {
    roll -= rateOf(game, config, name, rates[name]);
    return roll < 0;
  });
}

/** A penalty that takes the place of the play about to be run, if any. */
export function drawPenalty(game: GameState, config: Config, call: Call): Flag | null {
  const { rates } = config.league.penalties;
  const name =
    oneOf(game, config, rates, ["falseStart", "offside"]) ??
    (call === "rush" || call === "pass"
      ? oneOf(game, config, rates, ["holding", "defensivePersonalFoul", "offensivePersonalFoul"])
      : undefined) ??
    (call === "pass" ? oneOf(game, config, rates, ["defensiveInterference", "offensiveInterference"]) : undefined);
  return name ? enforce(game, config, name, game.yardsToGoal) : null;
}

/** A personal foul added to a run or pass that ended `spot` yards from the goal. */
export function drawFoulAfterPlay(game: GameState, config: Config, spot: number): Flag | null {
  const name = oneOf(game, config, config.league.penalties.afterPlay, ["defensivePersonalFoul", "offensivePersonalFoul"]);
  return name ? enforce(game, config, name, spot) : null;
}

function enforce(game: GameState, config: Config, name: PenaltyName, spot: number): Flag {
  const onDefense = DEFENSIVE.includes(name);
  let yards =
    name === "defensiveInterference"
      ? Math.round(quantile(config.league.penalties.interferenceYards, random(game.rng)))
      : FIXED_YARDS[name];

  const room = onDefense ? spot : 100 - spot; // to the goal line being approached
  // interference in the end zone puts the ball on the 2; everything else is half the distance
  if (name === "defensiveInterference") yards = Math.min(yards, room > 2 ? room - 2 : Math.floor(room / 2));
  else yards = Math.min(yards, Math.floor(room / 2));
  return { name, onDefense, yards };
}
