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
export interface ScheduledGame {
  id: string;
  /** the stage that plays it, e.g. "week-3" or "cfp-final" */
  stage: string;
  home: string;
  away: string;
  neutral: boolean;
  /** counts in the conference standings */
  conference: boolean;
  /** a name for special games, such as a bowl */
  label?: string;
}

export interface GameRecord extends ScheduledGame {
  /** [home, away] */
  score: [number, number];
  winner: string;
}

export interface SeasonState {
  year: number;
  seed: string;
  alignment: Alignment;
  schedule: ScheduledGame[];
  records: GameRecord[];
  /** how many stages have been played */
  played: number;
}

/** One step of the season: all the games played together, such as a week. */
export interface Stage {
  id: string;
  name: string;
  /** who plays, given everything played so far */
  games: (season: SeasonState, format: SeasonFormat) => ScheduledGame[];
}

/** Makes the regular-season schedule. A real schedule ignores the arguments; a generator would use them. */
export type ScheduleSource = (alignment: Alignment, seed: string) => ScheduledGame[];

/** One conference's teams from first to last, from the conference games played. */
export type StandingsRule = (records: GameRecord[], conference: Conference, seed: string) => string[];

/** Every team from best to worst, from the games played. */
export type RankingRule = (records: GameRecord[], teams: string[]) => string[];

export interface SeasonFormat {
  schedule: ScheduleSource;
  standings: StandingsRule;
  ranking: RankingRule;
  /** played in order after the regular season */
  postseason: Stage[];
}
