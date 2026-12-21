/** Shapes shared by the whole engine. The engine is pure: no file, network or console access. */

/**
 * The yes/no questions a run or pass is made of. Each team has one offense and
 * one defense rating per question, as a z-score: 0 = average FBS team, +1 = one
 * typical spread better. Positive is always good for the team that has it.
 * Must match SKILLS in scripts/fit.py.
 */
export const SKILLS = [
  "sack", "interception", "completion", "passExplosive", "passGain", "rushExplosive", "rushGain", "fumble",
] as const;
export type Skill = (typeof SKILLS)[number];
export type Ratings = Record<Skill, number>;

/** A passer's own effect on his team's pass plays (z-scores, positive = good for the offense). `plays` counts the team's dropbacks he took. */
export interface Quarterback {
  id: string;
  name: string;
  plays: number;
  offense: Partial<Ratings>;
}

/** A receiver's own effect on his team's pass plays when he is the target (z-scores, positive = good for the offense); `share` is the part of the team's targets he takes. */
export interface Receiver {
  id: string;
  name: string;
  position: string | null;
  share: number;
  offense: Partial<Ratings>;
}

/** A defender's own effect on his team's defense when he is on the field (z-scores, positive = good for the defense); `share` is the part of the team's snaps he plays. */
export interface Defender {
  id: string;
  name: string;
  position: string | null;
  share: number;
  defense: Partial<Ratings>;
}

export interface Team {
  id: string;
  name: string;
  abbr: string;
  conference: string;
  color: string;
  altColor: string;
  /** Free-text note on how the team plays. Not used by the engine. */
  style?: string;
  tendencies: {
    /** Share of normal-situation plays that are passes, e.g. 0.49 */
    passRate: number;
    /** z-score, positive = snaps the ball faster */
    pace: number;
    /** z-score, positive = goes for it on fourth down more */
    aggression: number;
  };
  offense: Ratings;
  defense: Ratings;
  /**
   * z-scores added to the ratings above on third and fourth downs and inside the 20 (finishing drives), for the skills
   * in LEVERAGE_SKILLS of scripts/fit.py. Missing in older team files.
   */
  leverage?: { offense: Partial<Ratings>; defense: Partial<Ratings> };
  /**
   * NFL: the team's passers, most used first. Each one's `offense` is his own z-scores on the pass skills, on top of the team's
   * (the team ratings above describe the usual mix of them). See quarterback.ts. Missing in college files and older NFL files.
   */
  quarterbacks?: Quarterback[];
  /** NFL: the team's most targeted receivers, then a league-average replacement; see receivers.ts. Missing in college files and older NFL files. */
  receivers?: Receiver[];
  /** NFL, 2016 to 2025 files: the team's most used defenders, then a league-average replacement; see defenders.ts. */
  defenders?: Defender[];
  /** z-scores: kicking = how often kicks go in, range = how long a kick the team will try */
  specialTeams: { kicking: number; range: number; punting: number };
  /** z-scores for penalties committed as the offense and as the defense; positive = fewer flags */
  discipline: { offense: number; defense: number };
  /** multiplier on the league's home advantage: 1 = average, 0 = none */
  homeField: number;
}

export type Stoppage = "incompletion" | "punt" | "fieldGoal" | "kickoff" | "turnover" | "score" | "timeout" | "penalty";

export type PersonalFoul = "defensivePersonalFoul" | "offensivePersonalFoul";
export type PenaltyName =
  | "falseStart" | "offside" | "holding" | "defensiveInterference" | "offensiveInterference" | PersonalFoul;

/** What real teams did in one game situation. Tables are quantiles of seconds used. */
export interface Situation {
  /** log-odds added to the usual pass rate for the down and distance */
  passShift: number;
  /** chance of a timeout after a run or catch, if the team has one */
  offTimeout: number;
  defTimeout: number;
  /** share of snaps that were kneel-downs */
  kneel: number;
  rush: number[];
  completion: number[];
  /** only where first downs stop the clock */
  firstDown?: number[];
}

/** Produced by scripts/calibrate.py (data/league-<year>.json). */
export interface League {
  /** chance of each thing happening between two average teams */
  rates: Record<Skill, number> & {
    pass: number;
    pickSix: number;
    fumbleTouchdown: number;
    puntReturnTouchdown: number;
    kickoffReturnTouchdown: number;
    extraPoint: number;
  };
  /** how much one rating point is worth: log-odds, except punting and range (yards) and pace (seconds) */
  scale: Record<Skill | "kicking" | "range" | "punting" | "pace" | "aggression" | "discipline", number>;
  /** log-odds the home offense gains (and the visiting offense loses) on each question */
  homeEdge: Record<Skill, number>;
  yards: {
    rushExplosive: number[];
    rushGain: number[];
    rushShort: number[];
    passExplosive: number[];
    passGain: number[];
    passShort: number[];
    sack: number[];
    puntNet: number[];
    kickoffStart: number[];
    turnoverShift: number[];
  };
  penalties: {
    /** chance per play, [home team on offense, road team on offense] */
    rates: Record<PenaltyName, [number, number]>;
    /** the same, for fouls added to a run or pass that stands */
    afterPlay: Record<PersonalFoul, [number, number]>;
    interferenceYards: number[];
  };
  passByDownAndDistance: number[][];
  /** share of fourth downs gone for, by field zone and distance */
  goOnFourth: number[][];
  kicking: {
    /** [a, b] with log-odds = a + b * kick distance */
    make: [number, number];
    attempt: [number, number];
    /** kick distance beyond which an average team does not try */
    longest: number;
  };
  clock: {
    /** by time of game, then score or field position: see situation.ts */
    situations: Situation[][];
    /** seconds used by plays that stop the clock or end a team's run of snaps */
    stoppage: { usual: Record<Stoppage, number[]>; twoMinute: Record<Stoppage, number[]> };
  };
  targetsPerTeamGame: Record<string, number>;
}

/** The only numbers not measured directly from plays (data/tuning.json). */
export interface Tuning {
  twoPoint: number;
}

/** Effects of down, distance and field position on each question (data/context.json). */
export interface Context {
  distances: number[];
  zones: number[];
  /** per question: a centering term, one effect for each (down, distance) cell, one for each field zone */
  shift: Partial<Record<Skill, { base: number; cell: number[]; zone: number[] }>>;
  /** extra log-odds on the gain questions this many yards from the goal line (index = yards to goal - 1) */
  goal: { rush: number[]; pass: number[] };
  /** how the score moves a fourth-down choice; lead effects are quarters 1-3 first, then quarter 4 */
  fourth: {
    leads: number[];
    go: { level: number; lead: number[] };
    kick: { level: number; distance: number[]; lead: number[] };
  };
}

/** How overtime is played. */
export type Overtime =
  /** untimed: each team gets a possession from the 25 per period, then single two-point tries */
  | { kind: "college" }
  /** timed, started by a kickoff. `ending` says when a score ends it: at once (suddenDeath), unless the first score is a
   *  field goal (modified), or only after both teams have had the ball (bothPossess). In every case the game is sudden
   *  death after both teams have had a possession. */
  | { kind: "nfl"; minutes: number; timeouts: number; ending: "suddenDeath" | "modified" | "bothPossess" };

/** The rules that differ between leagues and eras. These are rules of the game, not fitted numbers. */
export interface Rules {
  /** yards to goal a try is snapped from */
  tryFrom: number;
  overtime: Overtime;
  /** whether a game still tied when overtime runs out stays a tie (the NFL regular season) */
  ties: boolean;
}

export const COLLEGE_RULES: Rules = { tryFrom: 3, overtime: { kind: "college" }, ties: false };

export interface Config {
  league: League;
  tuning: Tuning;
  context?: Context;
  /** Rules of the league and season; college rules when left out. Games in a playoff use `playoff`. */
  rules?: { regular: Rules; playoff: Rules };
  /** NFL: how often a team's first-choice quarterback misses games (data/nfl/availability.json); everyone plays when left out */
  availability?: Availability;
  /** NFL: fitted late-game decisions (data/nfl/lategame.json); the hand-written rules apply when left out */
  lateGame?: LateGame;
}

/** The late-game rules fitted to the NFL by scripts/lategame_fit.py. See lategame.ts for how each part is read. */
export interface LateGame {
  fourth: {
    /** the offense's lead, inclusive upper bounds of each column */
    leads: number[];
    /** seconds left in the fourth quarter, inclusive upper bounds of each row; overtime is one more row */
    times: number[];
    /** log-odds added to the usual chance of going for it, [time row][lead column] */
    go: { cells: number[][] };
    /** the same for kicking rather than punting, plus the effect of the distance to go (Config.context's distances) */
    kick: { level: number; distance: number[]; cells: number[][] };
  };
  twoPoint: {
    /** the lead after the touchdown that the first column stands for */
    minLead: number;
    /** chance of going for two, [phase: first three quarters, fourth over 5:00, last 5:00 and overtime][lead - minLead] */
    rates: number[][];
  };
  kneel: {
    /** seconds left in the fourth quarter and the lead of the team with the ball: inclusive upper bounds */
    times: number[];
    leads: number[];
    /** chance of kneeling although the clock arithmetic of playcall.ts would not yet have the team do so, [time][lead] */
    rate: number[][];
  };
  walkOff: {
    /** yards to the goal line, inclusive upper bounds */
    yards: number[];
    /** chance of kicking on first, second or third down in overtime when a made field goal would end the game, [down - 1][yards] */
    rate: number[][];
  };
  onside: {
    /** seconds left in the fourth quarter and the trailing team's deficit: inclusive upper bounds */
    times: number[];
    deficits: number[];
    /** chance the team that just scored is kicked an onside kick to, [time][deficit] */
    attempt: number[][];
    /** chance the kicking team gets the ball back */
    recover: number;
    /** yards to goal of the offense that gets the ball, as quantiles: the kicking team after a recovery, the receivers after a failure */
    startRecovered: number[];
    startFailed: number[];
  };
}

/** A two-state chain: the chance he misses a game after playing the one before, and the chance he misses the next one too. */
export interface Availability {
  startOut: number;
  stayOut: number;
  /** the same chain for each of a team's most targeted receivers */
  receivers?: { startOut: number; stayOut: number };
  /** and for each of its most used defenders */
  defenders?: { startOut: number; stayOut: number };
}

/** 0 = home, 1 = away */
export type Side = 0 | 1;

/** Where a game starts when it is not the opening kickoff. Anything left out is the ordinary value for that point of the game. */
export interface GameStart {
  /** 1-4 */
  quarter?: number;
  /** seconds left in the quarter */
  clock?: number;
  /** [home, away] */
  score?: [number, number];
  /** timeouts left in this half, [home, away]; 3 each by default */
  timeouts?: [number, number];
  /** who received the opening kickoff, which decides who receives the second half (only matters in the first half) */
  openingReceiver?: Side;
  /** either a kickoff to this side, or this side's offense with the ball */
  kickoff?: Side;
  ball?: { offense: Side; down: number; distance: number; yardsToGoal: number };
}

export type Phase = "kickoff" | "scrimmage" | "try" | "final";

/** Plain JSON, so a game in progress can be saved and resumed exactly. */
export interface GameState {
  teams: [Team, Team];
  neutralSite: boolean;
  rng: { state: number };
  phase: Phase;
  /** 1-4, then 5 and up for overtime periods */
  quarter: number;
  /** seconds left in the quarter; 0 in overtime */
  clock: number;
  score: [number, number];
  /** offense, or the receiving team before a kickoff */
  possession: Side;
  openingReceiver: Side;
  /** left in this half, [home, away] */
  timeouts: [number, number];
  down: number;
  distance: number;
  yardsToGoal: number;
  /** overtime only: possessions finished in the current period (college) or in the whole overtime (NFL) */
  overtimePossessions: number;
  rules: Rules;
}

export type PlayType =
  | "rush" | "pass" | "sack" | "kneel" | "punt" | "fieldGoal"
  | "kickoff" | "extraPoint" | "twoPoint" | "periodEnd" | "penalty";

export type PlayResult =
  | "gain" | "complete" | "incomplete" | "interception" | "fumble"
  | "good" | "noGood" | "return" | "touchback" | "accepted";

export interface PlayEvent {
  type: PlayType;
  result: PlayResult;
  /** team that ran the play; for kickoffs, the receiving team */
  offense: Side;
  /** situation at the snap */
  quarter: number;
  clock: number;
  down: number;
  distance: number;
  yardsToGoal: number;
  yards: number;
  /** game seconds used, credited to the offense for time of possession */
  seconds: number;
  firstDown: boolean;
  touchdown: Side | null;
  safety: boolean;
  turnoverOnDowns: boolean;
  /**
   * Set on "penalty" events, where `yards` is what the offense gained or lost,
   * and on plays with a foul added, where `yards` is the play alone.
   */
  penalty: { name: PenaltyName; on: Side; yards: number } | null;
  /** team that called timeout after the play */
  timeout: Side | null;
  /** timeouts each team has left in the half after the play, [home, away] */
  timeouts: [number, number];
  /** score after the play */
  score: [number, number];
  /** kickoffs only: an onside kick, and whether the kicking team got the ball back */
  onside?: "recovered" | "failed";
}

/** The two leagues the simulator plays: college football ("cfb") and the NFL, each with its own folder of model files. */
export type LeagueId = "cfb" | "nfl";
