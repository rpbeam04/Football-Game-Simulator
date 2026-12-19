import { realFormat2026 } from "../season/format.js";
import { actualTeam, createSeason, isOver, playNextStage, stagesOf } from "../season/season.js";
import { teamsById } from "../season/teams.js";
export function newSession(setup, seed, postseason = "cfp12") {
    const format = realFormat2026(setup.data.schedule, setup.ranking, setup.kalman, postseason, setup.data.season);
    const season = createSeason(format, setup.data, seed);
    const conferenceOf = new Map(setup.data.alignment.conferences.flatMap((c) => c.teams.map((t) => [t, c.id])));
    return {
        season,
        format,
        teams: teamsById(setup.teams, setup.fcsProfile, setup.data.fcs),
        config: setup.config,
        stages: stagesOf(season, format),
        conferenceOf,
        players: setup.players,
    };
}
export const isFinished = (s) => isOver(s.season, s.format);
export const nextStage = (s) => s.stages[s.season.played];
/** The poll that was out when a stage was played, as team -> place. */
export function ranksBefore(s, stage) {
    const poll = s.season.polls[Math.min(stage, s.season.polls.length - 1)];
    return new Map(poll.map((team, i) => [team, i + 1]));
}
/** Games of a stage: the results if it has been played, otherwise what is scheduled. */
export function gamesOfStage(s, stage) {
    return stage < s.season.played ? s.season.records.filter((r) => r.round === stage) : s.stages[stage].games(s.season, s.format);
}
/** One stage. The page is redrawn by the caller. */
export function playStage(s) {
    return playNextStage(s.season, s.format, s.teams, s.config, true, s.players);
}
/** Name of the poll that came out before a stage, e.g. "Preseason" or "After Week 4". */
export function pollName(s, poll) {
    return poll === 0 ? "Preseason" : `After ${s.stages[poll - 1].name.toLowerCase().replace(/^week/, "Week")}`;
}
export const teamName = (s, id) => s.teams.get(id).name;
export const sleep = () => new Promise((resolve) => setTimeout(resolve, 0));
/** The two teams of a game as they were played (with this season's hidden strength), for replaying it from its seed. */
export function gameTeams(s, game) {
    return [actualTeam(s.teams.get(game.home), s.season, s.format), actualTeam(s.teams.get(game.away), s.season, s.format)];
}
/** The players of a game's two teams, when the season has names. */
export function gamePlayers(s, game) {
    return s.players ? [s.players.teams[game.home], s.players.teams[game.away]] : undefined;
}
