/** Play the same matchup many times and summarize it. */
import { boxScore } from "./boxScore.js";
import { simulateGame } from "./game.js";
export function simulateSeries(home, away, config, games, options = {}) {
    const wins = [0, 0];
    const totals = [{}, {}];
    let overtimeGames = 0;
    const scores = [];
    for (let i = 0; i < games; i++) {
        const { game, events } = simulateGame(home, away, config, {
            seed: `${options.seed ?? 1}:${i}`,
            neutralSite: options.neutralSite,
            start: options.start,
        });
        scores.push([game.score[0], game.score[1]]);
        wins[game.score[0] > game.score[1] ? 0 : 1] += 1;
        if (game.quarter > 4)
            overtimeGames += 1;
        boxScore(events).forEach((stats, side) => {
            for (const [key, value] of Object.entries(stats)) {
                if (typeof value === "number")
                    totals[side][key] = (totals[side][key] ?? 0) + value;
            }
        });
    }
    const average = totals.map((sum) => {
        const stats = { byQuarter: [] };
        for (const [key, value] of Object.entries(sum))
            stats[key] = value / games;
        return stats;
    });
    return { games, wins, average, overtimeGames, scores };
}
