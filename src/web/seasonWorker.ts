/** Plays a whole season off the main thread so the page stays responsive. */
import type { Config, Team } from "../engine/types.ts";
import { realFormat2026 } from "../season/format.ts";
import { createSeason, simulateSeason } from "../season/season.ts";
import { teamsById } from "../season/teams.ts";
import type { ApParams } from "../season/rankings.ts";
import type { SeasonData, SeasonState } from "../season/types.ts";

export interface SeasonJob {
  teams: Team[];
  fcsProfile: Team;
  data: SeasonData;
  config: Config;
  ranking: ApParams;
  seed: string;
}

self.onmessage = (message: MessageEvent<SeasonJob>) => {
  const { teams, fcsProfile, data, config, ranking, seed } = message.data;
  const format = realFormat2026(data.schedule, ranking);
  const season = createSeason(format, data, seed);
  const done: SeasonState = simulateSeason(season, format, teamsById(teams, fcsProfile, data.fcs), config);
  self.postMessage(done);
};
