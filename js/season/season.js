/**
 * The season loop: play each stage in order. A season is plain data (SeasonState),
 * so a multi-season dynasty can be a loop over createSeason() with offseason
 * steps between the seasons.
 */
import { boxScore } from "../engine/boxScore.js";
import { simulateGame } from "../engine/game.js";
import { createRng } from "../engine/rng.js";
import { attributePlays, starterMayMiss } from "../players/attribute.js";
import { passerFor, withPasserNamed } from "./quarterbacks.js";
import { defendersOut } from "./defenders.js";
import { receiversOut } from "./receivers.js";
import { withoutDefenders } from "../engine/defenders.js";
import { withoutReceivers } from "../engine/receivers.js";
import { playerBox } from "../players/box.js";
import { withStrength } from "../engine/strength.js";
import { drawShifts, startBeliefs, updateBeliefs } from "./kalman.js";
export const fbsTeams = (alignment) => [
    ...alignment.conferences.flatMap((c) => c.teams),
    ...alignment.independents,
];
/** Conference name by team id, for rankings that treat conferences differently. */
const conferenceNames = (alignment) => Object.fromEntries(alignment.conferences.flatMap((c) => c.teams.map((t) => [t, c.name])));
/** A season ready to play, with the preseason poll made from roster talent alone. */
export function createSeason(format, data, seed) {
    const { alignment, talent } = data;
    const keepsBeliefs = format.strength && data.strength && Object.keys(data.strength).length > 0;
    const beliefs = keepsBeliefs ? startBeliefs(data.strength) : undefined;
    const first = format.ranking({ records: [], teams: fbsTeams(alignment), talent, history: [], lastFinal: data.lastFinal, returning: data.returning, conferences: conferenceNames(alignment), beliefs });
    const season = { year: data.season, seed, alignment, talent, schedule: format.schedule(alignment, seed), records: [], polls: [first], played: 0 };
    if (beliefs && format.strength) {
        season.beliefs = beliefs;
        season.shifts = drawShifts(data.strength, createRng(`${seed}:strength`), format.strength);
    }
    return season;
}
/**
 * One stage per week of the regular season, then the format's postseason. The first postseason stage
 * is the conference championships; a scheduled week after them (Army-Navy, "late-15") plays right
 * after them, before the playoff.
 */
export function stagesOf(season, format) {
    const weeks = (prefix) => [...new Set(season.schedule.map((g) => g.stage).filter((id) => id.startsWith(prefix)))].map((id) => ({
        id, name: `Week ${id.slice(prefix.length)}`, poll: true,
        games: (s, f) => {
            const games = s.schedule.filter((g) => g.stage === id);
            const number = Number(id.slice(prefix.length));
            return prefix === "week-" && f.broadcast ? f.broadcast(games, number, id === lastWeek, s) : games;
        },
    }));
    const lastWeek = [...new Set(season.schedule.map((g) => g.stage).filter((id) => id.startsWith("week-")))].sort((a, b) => Number(a.slice(5)) - Number(b.slice(5))).at(-1);
    const championships = format.postseason.filter((s) => s.id === "championships");
    const playoff = format.postseason.filter((s) => s.id !== "championships");
    return [...weeks("week-"), ...championships, ...weeks("late-"), ...playoff];
}
export const isOver = (season, format) => season.played >= stagesOf(season, format).length;
/** Replaying a game with this seed gives the same game, so a front end can show its plays on demand. */
export const gameSeed = (season, game) => `${season.seed}:${game.id}`;
/** The team as it really is this season: its ratings plus the hidden strength drawn for it. */
export function actualTeam(team, season, format) {
    const shift = season.shifts?.[team?.id ?? ""];
    return team && shift && format.strength ? withStrength(team, shift / format.strength.pointsPerShift) : team;
}
/** The names a season has out for a game, per side: receivers and defenders. */
const unavailable = (record) => [0, 1].map((i) => [...(record.receiversOut?.[i] ?? []), ...(record.defendersOut?.[i] ?? [])]);
function play(game, round, season, format, teams, config, stats, players) {
    const rated = [actualTeam(teams.get(game.home), season, format), actualTeam(teams.get(game.away), season, format)];
    if (!rated[0] || !rated[1])
        throw new Error(`Game ${game.id}: no team for ${!rated[0] ? game.home : game.away}`);
    // who plays quarterback (NFL), drawn per team and round, and the teams as they play with him
    const passers = rated.map((team) => passerFor(team, season.seed, round, config.availability));
    const missing = rated.map((team) => receiversOut(team, season.seed, round, config.availability));
    const absent = rated.map((team) => defendersOut(team, season.seed, round, config.availability));
    const [home, away] = [0, 1].map((i) => withoutDefenders(withoutReceivers(withPasserNamed(rated[i], passers[i]), missing[i].map((r) => r.id)), absent[i].map((d) => d.id)));
    const seed = gameSeed(season, game);
    // anything after the regular season is a playoff game (the NFL plays on through overtime there)
    const playoff = !/^(week|late)-/.test(game.stage);
    const { game: result, events } = simulateGame(home, away, config, { seed, neutralSite: game.neutral, playoff });
    const score = result.score;
    const winner = score[0] > score[1] ? game.home : score[1] > score[0] ? game.away : "";
    const record = { ...game, score: [score[0], score[1]], winner, round };
    if (passers[0] && passers[1])
        record.quarterbacks = [passers[0], passers[1]];
    if (missing[0].length || missing[1].length)
        record.receiversOut = [missing[0].map((r) => r.name), missing[1].map((r) => r.name)];
    if (absent[0].length || absent[1].length)
        record.defendersOut = [absent[0].map((d) => d.name), absent[1].map((d) => d.name)];
    if (stats)
        record.stats = boxScore(events);
    if (stats && players)
        record.players = playerBox(events, attributePlays(events, [players.teams[game.home], players.teams[game.away]], seed, starterMayMiss(game.stage), [passers[0], passers[1]], unavailable(record)));
    return record;
}
/** Play the next stage and return its games. With a player file (and box scores) each game also gets player lines. */
export function playNextStage(season, format, teams, config, stats = true, players) {
    const stage = stagesOf(season, format)[season.played];
    if (!stage)
        throw new Error("The season is over");
    const records = stage.games(season, format).map((game) => play(game, season.played, season, format, teams, config, stats, players));
    season.records.push(...records);
    if (season.beliefs && format.strength)
        season.beliefs = updateBeliefs(season.beliefs, records, format.strength);
    season.played += 1;
    if (stage.poll) {
        const ranked = format.ranking({
            records: season.records, teams: fbsTeams(season.alignment), talent: season.talent, history: season.polls,
            conferences: conferenceNames(season.alignment), beliefs: season.beliefs,
        });
        season.polls.push(ranked);
    }
    return records;
}
/** `stats` = false skips the box scores, which many-season runs do not need. */
export function simulateSeason(season, format, teams, config, stats = true, players) {
    while (!isOver(season, format))
        playNextStage(season, format, teams, config, stats, players);
    return season;
}
