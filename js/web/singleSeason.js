import { gameSeed } from "../season/season.js";
import { champion } from "../season/summary.js";
import { byKickoff } from "../season/broadcast.js";
import { bracketTab } from "./bracketTab.js";
import { h } from "./dom.js";
import { gamesTab, sortGames } from "./gamesTab.js";
import { showGame } from "./gameView.js";
import { seasonCard } from "./share/cards.js";
import { shareButton } from "./share/shareButton.js";
import { pollsTab } from "./pollsTab.js";
import { standingsTab } from "./standingsTab.js";
import { statsTab } from "./statsTab.js";
import { teamsTab } from "./teamPage.js";
import { gamePassers, gamePlayers, gameTeams, isFinished, newSession, nextStage, playStage, ranksBefore, sleep, teamName } from "./seasonSession.js";
const TABS = [
    ["games", "Games", gamesTab],
    ["polls", "Polls", pollsTab],
    ["standings", "Standings", standingsTab],
    ["stats", "Stats", statsTab],
    ["teams", "Teams", teamsTab],
    ["bracket", "Playoff", bracketTab],
];
/** Returns a function that stops anything still running. */
export function showSingleSeason(root, setup, options, exit) {
    const session = newSession(setup, options.seed, options.postseason);
    const { season } = session;
    const first = setup.data.alignment.conferences[0];
    const ui = {
        tab: "games", stage: 0, filter: "all", poll: null, conference: first.id, statsMode: "national",
        category: "scoringOffense", playerCategory: "passYards", team: first.teams[0], teamPage: first.teams[0], teamView: "schedule", showAll: false, watch: new Set(),
    };
    let cancelled = false;
    let busy = false;
    let stopLive = () => { };
    const head = h("div", { className: "seasonhead wide-page" });
    const tabs = h("div", { className: "tabs" });
    const body = h("div");
    const ctx = { session, ui, weekly: options.weekly, redraw, open, openTeam };
    root.append(head, tabs, body);
    function drawHead() {
        const finished = isFinished(session);
        const next = nextStage(session);
        const winner = champion(season);
        const status = winner ? `${teamName(session, winner)} are the ${session.league === "nfl" ? "Super Bowl" : "national"} champions` : `Next: ${next?.name ?? ""}`;
        const buttons = [];
        if (!finished && options.weekly) {
            buttons.push(h("button", { className: "primary", disabled: busy, onclick: () => void advance() }, `Play ${next.name.toLowerCase().replace(/^week/, "Week")}`), h("button", { disabled: busy, onclick: () => void toEnd() }, "Simulate to the end"));
        }
        buttons.push(h("button", { onclick: () => { cancelled = true; stopLive(); exit(); } }, "New season"));
        head.replaceChildren(h("p", { className: "muted" }, `${season.year} season · seed ${options.seed} · ${status}`), ...buttons);
    }
    function redraw() {
        stopLive();
        stopLive = () => { };
        drawHead();
        tabs.hidden = false;
        tabs.replaceChildren(...TABS.filter(([id]) => id !== "polls" || session.league === "cfb").map(([id, label]) => h("button", { className: ui.tab === id ? "active" : "", onclick: () => { ui.tab = id; redraw(); } }, label)));
        body.replaceChildren(TABS.find(([id]) => id === ui.tab)[2](ctx), ...(champion(season) ? [shareButton(() => seasonCard(session), `${season.year}-season`)] : []));
    }
    function openTeam(team) {
        if (!session.conferenceOf.has(team) && !season.alignment.independents.includes(team))
            return; // FCS opponents have no page
        ui.tab = "teams";
        ui.teamPage = team;
        redraw();
    }
    /** The poll places the teams held going into the game. */
    function ranksOf(game) {
        const ranks = ranksBefore(session, "round" in game ? game.round : season.played);
        return [ranks.get(game.home), ranks.get(game.away)];
    }
    /** A finished game, replayed from its seed: the same game, with its stats and plays. */
    function open(game) {
        stopLive();
        const view = h("div");
        body.replaceChildren(h("button", { style: "margin-bottom:0.75rem", onclick: redraw }, "Back to the season"), h("h1", {}, game.label ?? "Game"), view);
        const round = "round" in game ? game.round : season.played;
        stopLive = showGame(view, gameTeams(session, game, round), session.config, {
            passers: gamePassers(session, game, round), neutralSite: game.neutral, seed: gameSeed(season, game), live: false, ranks: ranksOf(game), players: gamePlayers(session, game), stage: game.stage, label: game.label, broadcast: game.broadcast, openTeam,
        });
    }
    /** Shows one game being played live until the viewer moves on. */
    function watch(game, place, of, stage) {
        return new Promise((resolve) => {
            const view = h("div");
            const next = h("button", { className: "primary" }, place < of ? "Next game" : "Finish the week");
            body.replaceChildren(h("p", { className: "muted" }, `${stage}: watching game ${place} of ${of}`), next, view);
            stopLive = showGame(view, gameTeams(session, game, season.played), session.config, {
                passers: gamePassers(session, game, season.played), neutralSite: game.neutral, seed: gameSeed(season, game), live: true, ranks: ranksOf(game), players: gamePlayers(session, game), stage: game.stage, label: game.label, broadcast: game.broadcast,
            });
            next.onclick = () => {
                stopLive();
                stopLive = () => { };
                resolve();
            };
        });
    }
    async function advance() {
        if (busy)
            return;
        busy = true;
        tabs.hidden = true; // the tabs would leave the games being watched
        drawHead();
        const index = season.played;
        const stage = session.stages[index];
        const week = stage.games(season, session.format);
        // watched in the order they kick off (the best teams first where there is no TV schedule)
        const ordered = week.some((g) => g.broadcast) ? byKickoff(week) : sortGames(week, ranksBefore(session, index));
        const watched = ordered.filter((g) => ui.watch.has(g.id));
        for (let i = 0; i < watched.length && !cancelled; i++)
            await watch(watched[i], i + 1, watched.length, stage.name);
        if (cancelled)
            return;
        ui.watch.clear();
        playStage(session);
        ui.stage = index;
        ui.poll = null;
        busy = false;
        redraw();
    }
    async function toEnd() {
        busy = true;
        tabs.hidden = true;
        ui.watch.clear();
        const bar = h("span");
        body.replaceChildren(h("p", { className: "muted" }, "Simulating the season…"), h("div", { className: "progress" }, bar));
        drawHead();
        while (!isFinished(session) && !cancelled) {
            playStage(session);
            bar.style.width = `${(100 * season.played) / session.stages.length}%`;
            await sleep(); // let the page paint between weeks
        }
        if (cancelled)
            return;
        busy = false;
        ui.poll = null;
        ui.stage = session.stages.length - 1;
        redraw();
    }
    if (options.weekly)
        redraw();
    else
        void toEnd();
    return () => {
        cancelled = true;
        stopLive();
    };
}
