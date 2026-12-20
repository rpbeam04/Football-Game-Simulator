/** Plays a batch of seasons off the main thread and adds up what happened. */
import type { Config, LeagueId, Team } from "../engine/types.ts";
import { addSeason, emptyAggregate, summarize, type Aggregate } from "../season/aggregate.ts";
import { nflFormat } from "../season/nflFormat.ts";
import { realFormat2026 } from "../season/format.ts";
import type { KalmanParams } from "../season/kalman.ts";
import type { PostseasonKey } from "../season/postseason.ts";
import type { ApParams } from "../season/rankings.ts";
import { createSeason, simulateSeason } from "../season/season.ts";
import { teamsById } from "../season/teams.ts";
import type { SeasonData } from "../season/types.ts";

export interface ManyJob {
  teams: Team[];
  fcsProfile: Team;
  data: SeasonData;
  config: Config;
  league: LeagueId;
  ranking?: ApParams;
  kalman: KalmanParams;
  seeds: string[];
  postseason: PostseasonKey;
}

export type ManyMessage = { progress: number } | { aggregate: Aggregate };

self.onmessage = (message: MessageEvent<ManyJob>) => {
  const { teams, fcsProfile, data, config, league, ranking, kalman, seeds, postseason } = message.data;
  const format = league === "nfl" ? nflFormat(data.schedule, kalman, data.season) : realFormat2026(data.schedule, ranking!, kalman, postseason, data.season);
  const map = teamsById(teams, fcsProfile, data.fcs);
  const total = emptyAggregate();
  for (const seed of seeds) {
    const season = simulateSeason(createSeason(format, data, seed), format, map, config, false);
    addSeason(total, summarize(season, format));
    self.postMessage({ progress: 1 } satisfies ManyMessage);
  }
  self.postMessage({ aggregate: total } satisfies ManyMessage);
};
