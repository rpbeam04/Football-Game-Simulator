/** Runs a long series off the main thread so the page stays responsive. */
import { simulateSeries } from "../engine/series.ts";
import type { Config, GameStart, Team } from "../engine/types.ts";

export interface SeriesJob {
  home: Team;
  away: Team;
  config: Config;
  games: number;
  seed: string;
  neutralSite: boolean;
  /** the game starts here instead of at the opening kickoff */
  start?: GameStart;
}

self.onmessage = (message: MessageEvent<SeriesJob>) => {
  const { home, away, config, games, ...options } = message.data;
  self.postMessage(simulateSeries(home, away, config, games, options));
};
