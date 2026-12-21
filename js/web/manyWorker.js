import { addSeason, emptyAggregate, summarize } from "../season/aggregate.js";
import { nflFormat } from "../season/nflFormat.js";
import { realFormat2026 } from "../season/format.js";
import { createSeason, simulateSeason } from "../season/season.js";
import { teamsById } from "../season/teams.js";
self.onmessage = (message) => {
    const { teams, fcsProfile, data, config, league, ranking, kalman, seeds, postseason } = message.data;
    const format = league === "nfl" ? nflFormat(data.schedule, kalman, data.season) : realFormat2026(data.schedule, ranking, kalman, postseason, data.season);
    const map = teamsById(teams, fcsProfile, data.fcs);
    const total = emptyAggregate();
    for (const seed of seeds) {
        const season = simulateSeason(createSeason(format, data, seed), format, map, config, false);
        addSeason(total, summarize(season, format));
        self.postMessage({ progress: 1 });
    }
    self.postMessage({ aggregate: total });
};
