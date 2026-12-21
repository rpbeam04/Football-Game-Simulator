/** What a run of many seasons keeps from each one, and how the seasons add up. */
import { nflField } from "./nflPostseason.js";
import { fieldOf, regularRecords } from "./postseason.js";
export function summarize(season, format) {
    const nfl = format.playoff.key === "nfl";
    const final = season.records.find((r) => r.stage === (nfl ? "nfl-super-bowl" : "cfp-final"));
    const records = {};
    const fbs = new Set([...season.alignment.conferences.flatMap((c) => c.teams), ...season.alignment.independents]);
    for (const game of regularRecords(season.records)) {
        for (const team of [game.home, game.away]) {
            if (!fbs.has(team))
                continue;
            const line = (records[team] ??= [0, 0, 0, 0]);
            if (game.winner === "")
                continue; // a tie is neither a win nor a loss here
            const won = game.winner === team ? 1 : 0;
            line[won ? 0 : 1] += 1;
            if (game.conference)
                line[won ? 2 : 3] += 1;
        }
    }
    return {
        champion: final.winner,
        finalist: final.winner === final.home ? final.away : final.home,
        playoff: nfl ? nflField(season, format, format.playoff).seeds : fieldOf(season, format.playoff).seeds,
        top25: season.polls.at(-1).slice(0, nfl ? 32 : 25), // the NFL ranks every team
        conferenceChampions: season.records.filter((r) => r.stage === (nfl ? "nfl-conference" : "championships")).map((r) => r.winner),
        records,
    };
}
export const emptyAggregate = () => ({
    seasons: 0, champion: {}, finalist: {}, playoff: {}, conferenceChampion: {}, top25: {}, records: {},
});
const bump = (counts, team, by = 1) => {
    counts[team] = (counts[team] ?? 0) + by;
};
export function addSeason(total, s) {
    total.seasons += 1;
    bump(total.champion, s.champion);
    bump(total.finalist, s.finalist);
    s.playoff.forEach((t) => bump(total.playoff, t));
    s.conferenceChampions.forEach((t) => bump(total.conferenceChampion, t));
    s.top25.forEach((team, i) => {
        const line = (total.top25[team] ??= { seasons: 0, top10: 0, places: 0 });
        line.seasons += 1;
        line.top10 += i < 10 ? 1 : 0;
        line.places += i + 1;
    });
    for (const [team, record] of Object.entries(s.records)) {
        const line = (total.records[team] ??= [0, 0, 0, 0]);
        record.forEach((n, i) => (line[i] += n));
    }
    return total;
}
export function mergeAggregates(a, b) {
    const out = emptyAggregate();
    for (const part of [a, b]) {
        out.seasons += part.seasons;
        for (const key of ["champion", "finalist", "playoff", "conferenceChampion"]) {
            for (const [team, n] of Object.entries(part[key]))
                bump(out[key], team, n);
        }
        for (const [team, line] of Object.entries(part.top25)) {
            const mine = (out.top25[team] ??= { seasons: 0, top10: 0, places: 0 });
            mine.seasons += line.seasons;
            mine.top10 += line.top10;
            mine.places += line.places;
        }
        for (const [team, record] of Object.entries(part.records)) {
            const mine = (out.records[team] ??= [0, 0, 0, 0]);
            record.forEach((n, i) => (mine[i] += n));
        }
    }
    return out;
}
