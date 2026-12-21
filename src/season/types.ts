import type { TeamStats } from "../engine/boxScore.ts";
import type { PlayerLines } from "../players/types.ts";
import type { Beliefs, KalmanParams } from "./kalman.ts";
import type { Postseason } from "./postseason.ts";

/**
 * Shapes shared by the season code. Like the engine it is pure, and a season is
 * plain JSON so it can be saved. Each way a season can differ is its own small
 * interface, so alignments, schedules, standings, rankings and postseasons swap
 * independently (see format.ts for how they are put together).
 */

export interface Conference {
  id: string;
  name: string;
  teams: string[];
  /** division name -> team ids, for conferences that have them */
  divisions: Record<string, string[]> | null;
  /** how the title game is filled, or null when the conference has none */
  championship: "topTwo" | "divisionWinners" | null;
}

export interface Alignment {
  conferences: Conference[];
  independents: string[];
}

/** One game to be played. Teams are ids; FCS opponents have ids too. */
/** When and where a game is shown, in Eastern time. */
export interface Broadcast {
  day: "Thu" | "Fri" | "Sat" | "Sun" | "Mon";
  time: string;
  channel: string;
}

export interface ScheduledGame {
  id: string;
  /** the stage that plays it, e.g. "week-3", "late-15" (after the conference championships) or "cfp-final" */
  stage: string;
  home: string;
  away: string;
  neutral: boolean;
  /** counts in the conference standings */
  conference: boolean;
  /** a name for special games, such as a bowl */
  label?: string;
  /** the window and channel, for seasons that have a broadcast model (the NFL) */
  broadcast?: Broadcast;
}

export interface GameRecord extends ScheduledGame {
  /** [home, away] */
  score: [number, number];
  /** the winning team's id; empty for a tie (only where the rules allow ties) */
  winner: string;
  /** which stage played it, counting from 0; the poll before it is polls[round] */
  round: number;
  /** [home, away] box scores, unless the season was played without them */
  stats?: [TeamStats, TeamStats];
  /** [home, away] player lines, when the season was played with real players (and box scores) */
  players?: [PlayerLines, PlayerLines];
  /** [home, away] who played quarterback, when the teams list their passers (NFL) */
  quarterbacks?: [string, string];
  /** NFL: the listed receivers who missed the game, for [home, away] (names) */
  receiversOut?: [string[], string[]];
  /** NFL, 2016 to 2025 files: the listed defenders who missed the game, for [home, away] (names) */
  defendersOut?: [string[], string[]];
}

/** A season's setup, as stored in data/seasons/<year>.json. */
export interface SeasonData {
  season: number;
  alignment: Alignment;
  /** FCS opponents on the schedule, by real name */
  fcs: { id: string; name: string }[];
  /** roster talent as a z-score by FBS team id: the ranking model's starting point */
  talent: Record<string, number>;
  /** last season's final poll, best first: the preseason poll starts from it. Missing when unknown. */
  lastFinal?: string[];
  /** share of last season's usage that returns, minus the FBS average, by team id: the preseason poll's other input */
  returning?: Record<string, number>;
  /** [mean, standard deviation] of each FBS team's strength in points before the season, by team id: the filter's starting beliefs */
  strength?: Record<string, [number, number]>;
  schedule: ScheduledGame[];
}

export interface SeasonState {
  year: number;
  seed: string;
  alignment: Alignment;
  schedule: ScheduledGame[];
  talent: Record<string, number>;
  records: GameRecord[];
  /** every poll so far, each all FBS teams best first. polls[0] is the preseason poll; polls[k] comes before stage k */
  polls: string[][];
  /** how many stages have been played */
  played: number;
  /** what the season's strength filter believes about each team, after the stages played. Missing when the season has no filter. */
  beliefs?: Beliefs;
  /** each team's hidden strength in points beyond what its ratings say, drawn when the season was made */
  shifts?: Record<string, number>;
}

/** One step of the season: all the games played together, such as a week. */
export interface Stage {
  id: string;
  name: string;
  /** whether a new poll comes out after this stage */
  poll: boolean;
  /** who plays, given everything played so far */
  games: (season: SeasonState, format: SeasonFormat) => ScheduledGame[];
}

/** Makes the regular-season schedule. A real schedule ignores the arguments; a generator would use them. */
export type ScheduleSource = (alignment: Alignment, seed: string) => ScheduledGame[];

/** One conference's teams from first to last, from the conference games played. */
export type StandingsRule = (records: GameRecord[], conference: Conference, seed: string) => string[];

export interface RankingInput {
  /** games played so far, in order */
  records: GameRecord[];
  /** every FBS team */
  teams: string[];
  talent: Record<string, number>;
  /** the polls so far, best first; history[k] came before stage k */
  history: string[][];
  /** last season's final poll, best first. Only the preseason poll (empty history) uses it. */
  lastFinal?: string[];
  /** returning usage by team id, relative to the FBS average. Only the preseason poll uses it. */
  returning?: Record<string, number>;
  /** conference name by team id, for the polls after the preseason */
  conferences?: Record<string, string>;
  /** what the strength filter believes about each team, when the season keeps one (rankings by strength use it) */
  beliefs?: Beliefs;
}

/** Every FBS team from best to worst, for the poll that comes next. */
export type RankingRule = (input: RankingInput) => string[];

export interface SeasonFormat {
  schedule: ScheduleSource;
  standings: StandingsRule;
  ranking: RankingRule;
  /** how team strength is believed and drawn; leave out to play every team exactly as rated */
  strength?: KalmanParams;
  /** played in order after the regular season: the conference championships (when the format has them) and the playoff rounds */
  postseason: Stage[];
  /** gives each game of a regular-season week its window and channel: the week's games, its number, and whether it is the last */
  broadcast?: (games: ScheduledGame[], week: number, last: boolean, season: SeasonState) => ScheduledGame[];
  /** the playoff those stages play: its field and bracket, for front ends that draw it */
  playoff: Postseason;
}
