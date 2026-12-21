/** A season being played in the page: its state, format and teams, and what the screens ask of them. */
import type { Config, LeagueId, Team } from "../engine/types.ts";
import { realFormat2026 } from "../season/format.ts";
import type { BroadcastData } from "../season/broadcast.ts";
import { nflFormat } from "../season/nflFormat.ts";
import type { PlayerFile, TeamPlayers } from "../players/types.ts";
import type { KalmanParams } from "../season/kalman.ts";
import type { PostseasonKey } from "../season/postseason.ts";
import type { ApParams } from "../season/rankings.ts";
import { passerFor, withPasserNamed } from "../season/quarterbacks.ts";
import { defendersOut } from "../season/defenders.ts";
import { receiversOut } from "../season/receivers.ts";
import { withoutDefenders } from "../engine/defenders.ts";
import { withoutReceivers } from "../engine/receivers.ts";
import { actualTeam, createSeason, isOver, playNextStage, stagesOf } from "../season/season.ts";
import { teamsById } from "../season/teams.ts";
import type { GameRecord, ScheduledGame, SeasonData, SeasonFormat, SeasonState, Stage } from "../season/types.ts";

/** Everything loaded when the page opens. */
export interface SeasonSetup {
  teams: Team[];
  fcsProfile: Team;
  data: SeasonData;
  config: Config;
  /** which league this is; the NFL has no poll, so its ranking parameters are missing */
  league: LeagueId;
  ranking?: ApParams;
  /** the NFL's TV windows and channels (data/nfl/broadcast.json) */
  broadcast?: BroadcastData;
  kalman: KalmanParams;
  /** names for the players; missing when the year has no player file */
  players?: PlayerFile;
  /** the seasons that can be played, newest first, and how to switch to another (the page reloads that year's data) */
  years?: number[];
  changeYear?: (year: number) => void;
}

export interface Session {
  season: SeasonState;
  format: SeasonFormat;
  teams: Map<string, Team>;
  config: Config;
  stages: Stage[];
  league: LeagueId;
  /** which conference each FBS team is in */
  conferenceOf: Map<string, string>;
  players?: PlayerFile;
}

export function newSession(setup: SeasonSetup, seed: string, postseason: PostseasonKey = "cfp12"): Session {
  const format =
    setup.league === "nfl"
      ? nflFormat(setup.data.schedule, setup.kalman, setup.data.season, setup.broadcast)
      : realFormat2026(setup.data.schedule, setup.ranking!, setup.kalman, postseason, setup.data.season);
  const season = createSeason(format, setup.data, seed);
  const conferenceOf = new Map(setup.data.alignment.conferences.flatMap((c) => c.teams.map((t) => [t, c.id] as const)));
  return {
    season,
    format,
    teams: teamsById(setup.teams, setup.fcsProfile, setup.data.fcs),
    config: setup.config,
    stages: stagesOf(season, format),
    league: setup.league,
    conferenceOf,
    players: setup.players,
  };
}

export const isFinished = (s: Session) => isOver(s.season, s.format);
export const nextStage = (s: Session): Stage | undefined => s.stages[s.season.played];

/** The poll that was out when a stage was played, as team -> place. */
export function ranksBefore(s: Session, stage: number): Map<string, number> {
  if (s.league === "nfl") return new Map(); // the NFL has no rankings to show
  const poll = s.season.polls[Math.min(stage, s.season.polls.length - 1)];
  return new Map(poll.map((team, i) => [team, i + 1]));
}

/** Games of a stage: the results if it has been played, otherwise what is scheduled. */
export function gamesOfStage(s: Session, stage: number): (ScheduledGame | GameRecord)[] {
  return stage < s.season.played ? s.season.records.filter((r) => r.round === stage) : s.stages[stage].games(s.season, s.format);
}

/** One stage. The page is redrawn by the caller. */
export function playStage(s: Session): GameRecord[] {
  return playNextStage(s.season, s.format, s.teams, s.config, true, s.players);
}

/** Name of the poll that came out before a stage, e.g. "Preseason" or "After Week 4". */
export function pollName(s: Session, poll: number): string {
  return poll === 0 ? "Preseason" : `After ${s.stages[poll - 1].name.toLowerCase().replace(/^week/, "Week")}`;
}

export const teamName = (s: Session, id: string) => s.teams.get(id)!.name;
export const sleep = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Who plays quarterback for [home, away] in a game of this round (NFL; undefined where teams list no passers). */
export function gamePassers(s: Session, game: ScheduledGame, round: number): [string | undefined, string | undefined] {
  const [home, away] = [actualTeam(s.teams.get(game.home), s.season, s.format)!, actualTeam(s.teams.get(game.away), s.season, s.format)!];
  return [passerFor(home, s.season.seed, round, s.config.availability), passerFor(away, s.season.seed, round, s.config.availability)];
}

/** The two teams of a game as they were played (with this season's hidden strength and passers), for replaying it from its seed. */
export function gameTeams(s: Session, game: ScheduledGame, round: number): [Team, Team] {
  const passers = gamePassers(s, game, round);
  const played = [game.home, game.away].map((id, i) => {
    const team = actualTeam(s.teams.get(id), s.season, s.format)!;
    const without = withoutReceivers(withPasserNamed(team, passers[i]), receiversOut(team, s.season.seed, round, s.config.availability).map((r) => r.id));
    return withoutDefenders(without, defendersOut(team, s.season.seed, round, s.config.availability).map((d) => d.id));
  });
  return [played[0], played[1]];
}

/** The players of a game's two teams, when the season has names. */
export function gamePlayers(s: Session, game: ScheduledGame): [TeamPlayers | undefined, TeamPlayers | undefined] | undefined {
  return s.players ? [s.players.teams[game.home], s.players.teams[game.away]] : undefined;
}
