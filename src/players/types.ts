/**
 * Real players, as names only. A team's players are weighted lists to draw from (data/players/<year>.json,
 * built by scripts/build_players.py); drawing never changes what happened in a game, it only says who it happened to.
 */

/** [name, jersey, position, weight, sack weight (defenders only)] */
export type Entry = [name: string, jersey: number | null, position: string, weight: number, sacks?: number];

export interface TeamPlayers {
  /** passers, weighted by pass usage */
  pass: Entry[];
  /** ball carriers, weighted by rushing usage */
  rush: Entry[];
  /** pass catchers, weighted by pass usage */
  target: Entry[];
  /** defenders: weight = tackles, fifth item = sacks */
  defend: Entry[];
  kicker: [name: string, jersey: number | null] | null;
  punter: [name: string, jersey: number | null] | null;
}

export interface PlayerFile {
  year: number;
  teams: Record<string, TeamPlayers>;
}

export interface Player {
  name: string;
  jersey: number | null;
  position: string;
}

/** Who was involved in one play. Fields are absent when the play has no such part or the team has no player data. */
export interface Actors {
  passer?: Player;
  rusher?: Player;
  target?: Player;
  tackler?: Player;
  sacker?: Player;
  interceptor?: Player;
  kicker?: Player;
}

/** One player's counting stats in one game, or added up over a season. */
export interface PlayerLine {
  name: string;
  position: string;
  jersey: number | null;
  team?: string;
  completions: number;
  attempts: number;
  passYards: number;
  passTouchdowns: number;
  interceptions: number;
  carries: number;
  rushYards: number;
  rushTouchdowns: number;
  receptions: number;
  targets: number;
  receivingYards: number;
  receivingTouchdowns: number;
  tackles: number;
  sacks: number;
  /** passes intercepted */
  picks: number;
  fieldGoalsMade: number;
  fieldGoalsAttempted: number;
  extraPointsMade: number;
  extraPointsAttempted: number;
  punts: number;
}

/** Players of one team by name. */
export type PlayerLines = Record<string, PlayerLine>;
