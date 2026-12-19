/** The web front end: menu, matchup setup and navigation. The engine does the rest. */
import type { Config, Team } from "../engine/types.ts";
import type { PlayerFile } from "../players/types.ts";
import { card, h, logo } from "./dom.ts";
import { showGame } from "./gameView.ts";
import { showRatings, type RatingsFile } from "./ratingsView.ts";
import { kalmanParams } from "../season/kalman.ts";
import { showSeason } from "./seasonView.ts";
import { showSituation } from "./situationView.ts";
import { showSeries } from "./seriesView.ts";
import { textSizeButtons } from "./textSize.ts";

const SEASON = 2026;
/** Seasons the Season page can play, newest first (npm run build:web copies each year's files). */
const SEASON_YEARS = [2026, 2025, 2024, 2021, 2016, 2011, 2007, 2005];
const MAX_GAMES = 10_000;

const app = document.getElementById("app")!;
document.querySelector("header")!.append(textSizeButtons());
let config: Config;
let teams: Team[];
let ratings: RatingsFile;
let fcsProfile: Team;
/** remembered while the page is open */
const setup = { home: "texas", away: "boise-state", neutralSite: false, live: false, many: false, games: 1000, seed: "" };
let stopCurrent = () => {};
let seasonYear = SEASON;

async function fetchJson(path: string) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Could not load ${path}`);
  return response.json();
}

/** A year's player names, or nothing when that year has none (the page then uses team names). */
const playerFiles = new Map<number, Promise<PlayerFile | undefined>>();
function loadPlayers(year: number): Promise<PlayerFile | undefined> {
  if (!playerFiles.has(year)) playerFiles.set(year, fetchJson(`data/players/${year}.json`).catch(() => undefined));
  return playerFiles.get(year)!;
}

function menu(): void {
  const item = (title: string, text: string, open?: () => void) =>
    h("button", { onclick: open, disabled: !open }, h("strong", {}, title), h("span", { className: "muted" }, text));
  app.append(
    h(
      "div",
      { className: "menu" },
      h("h1", {}, "Main menu"),
      item("Game", "Simulate one matchup, once or many times", () => (location.hash = "#/game")),
      item("Power ratings", "Every team against an average one", () => (location.hash = "#/ratings")),
      item("Season (beta)", "Beta: a real schedule (2026, or an older season back to 2005), conference titles and playoff, simulated", () => (location.hash = "#/season")),
      item("Dynasty", "Coming soon"),
      item("Situation", "Enter a game state, such as the score at halftime, and simulate the rest of the game", () => (location.hash = "#/situation")),
    ),
  );
}

function teamPicker(label: string, side: "home" | "away"): HTMLElement {
  const badge = h("span");
  const select = h("select", {}, ...teams.map((t) => h("option", { value: t.id }, t.name)));
  const draw = () => badge.replaceChildren(logo(teams.find((t) => t.id === setup[side])!, "#ffffff"));
  select.value = setup[side];
  select.onchange = () => {
    setup[side] = select.value;
    draw();
  };
  draw();
  return h("div", { className: "pick" }, badge, h("label", {}, h("span", { className: "muted" }, label), select));
}

function toggle(label: string, key: "neutralSite" | "live"): HTMLElement {
  const box = h("input", { type: "checkbox", checked: setup[key] });
  box.onchange = () => (setup[key] = box.checked);
  return h("label", { className: "toggle" }, label, box);
}

function setupScreen(): void {
  const live = toggle("Watch live", "live");
  const count = h("input", { type: "number", min: "2", max: String(MAX_GAMES), value: String(setup.games), inputMode: "numeric" });
  count.onchange = () => {
    setup.games = Math.min(Math.max(Math.round(Number(count.value)) || 1000, 2), MAX_GAMES);
    count.value = String(setup.games);
  };
  const countRow = h("label", {}, h("span", { className: "muted" }, `Number of games (up to ${MAX_GAMES.toLocaleString()})`), count);

  const modes = [false, true].map((many) => h("button", { onclick: () => pickMode(many) }, many ? "Many games" : "One game"));
  const pickMode = (many: boolean) => {
    setup.many = many;
    modes.forEach((button, i) => button.classList.toggle("active", (i === 1) === many));
    countRow.hidden = !many;
    live.classList.toggle("off", many);
    live.querySelector("input")!.disabled = many;
  };

  const swap = h("button", {}, "Swap home and away");
  swap.onclick = () => {
    [setup.home, setup.away] = [setup.away, setup.home];
    route();
  };

  const seed = h("input", { type: "text", value: setup.seed, placeholder: "Random" });
  seed.oninput = () => (setup.seed = seed.value.trim());

  app.append(
    h("h1", {}, "Game"),
    card(null, teamPicker("Away", "away"), teamPicker("Home", "home"), h("div", { className: "row" }, swap)),
    card(
      null,
      h("div", { className: "row modes", style: "margin-bottom:10px" }, ...modes),
      countRow,
      toggle("Neutral site", "neutralSite"),
      live,
      h("details", {}, h("summary", { className: "muted" }, "Replay a seed"), seed),
    ),
    h("button", { className: "primary", onclick: () => (location.hash = "#/play") }, "Simulate"),
  );
  pickMode(setup.many);
}

function play(): void {
  const home = teams.find((t) => t.id === setup.home)!;
  const away = teams.find((t) => t.id === setup.away)!;
  const seed = setup.seed || String(Math.floor(Math.random() * 1e9));
  const view = h("div");
  app.append(
    h(
      "div",
      { className: "row", style: "margin-bottom:12px" },
      h("button", { onclick: () => (location.hash = "#/game") }, "Change matchup"),
      h("button", { onclick: () => route() }, "Run again"),
    ),
    view,
  );
  if (setup.many) {
    stopCurrent = showSeries(view, { home, away, config, games: setup.games, seed, neutralSite: setup.neutralSite });
    return;
  }
  let stop = () => {};
  let cancelled = false;
  stopCurrent = () => {
    cancelled = true;
    stop();
  };
  void loadPlayers(SEASON).then((players) => {
    if (cancelled) return;
    stop = showGame(view, [home, away], config, {
      neutralSite: setup.neutralSite, seed, live: setup.live, players: players && [players.teams[home.id], players.teams[away.id]],
    });
  });
}

/** The setup file is fetched on first use, so the menu loads without it. */
function season(): void {
  app.append(h("p", { className: "muted" }, "Loading…"));
  let cancelled = false;
  let stop = () => {};
  stopCurrent = () => {
    cancelled = true;
    stop();
  };
  const year = seasonYear;
  Promise.all([
    loadPlayers(year),
    fetchJson(`data/seasons/${year}.json`), fetchJson("data/ranking.json"), fetchJson("data/kalman.json"),
    fetchJson(`data/league-${year}.json`), fetchJson(`data/teams/fbs-${year}.json`),
  ]).then(
    ([players, file, ranking, kalman, league, teamFile]) => {
      if (cancelled) return;
      app.replaceChildren();
      const data = {
        season: file.season,
        alignment: { conferences: file.conferences, independents: file.independents },
        fcs: file.fcs,
        talent: file.talent,
        lastFinal: file.lastFinal,
        returning: file.returning,
        strength: file.strength,
        schedule: file.schedule,
      };
      const yearConfig: Config = { league, tuning: config.tuning, context: config.context };
      const changeYear = (next: number) => {
        seasonYear = next;
        route();
      };
      stop = showSeason(app, {
        teams: teamFile.teams as Team[], fcsProfile: teamFile.fcs, data, config: yearConfig, ranking, kalman: kalmanParams(kalman),
        years: SEASON_YEARS, changeYear, players,
      });
    },
    (error: Error) => {
      if (!cancelled) app.textContent = `${error.message}. Check your connection and reload.`;
    },
  );
}

function route(): void {
  stopCurrent();
  stopCurrent = () => {};
  app.replaceChildren();
  if (location.hash === "#/game") setupScreen();
  else if (location.hash === "#/play") play();
  else if (location.hash === "#/ratings") showRatings(app, teams, ratings);
  else if (location.hash === "#/season") season();
  else if (location.hash === "#/situation") stopCurrent = showSituation(app, teams, config);
  else menu();
  window.scrollTo(0, 0);
}

try {
  const [league, tuning, context, file, rated] = await Promise.all([
    fetchJson(`data/league-${SEASON}.json`),
    fetchJson("data/tuning.json"),
    fetchJson("data/context.json"),
    fetchJson(`data/teams/fbs-${SEASON}.json`),
    fetchJson(`data/ratings-${SEASON}.json`),
  ]);
  config = { league, tuning, context };
  ratings = rated;
  teams = (file.teams as Team[]).sort((a, b) => a.name.localeCompare(b.name));
  fcsProfile = file.fcs;
  window.addEventListener("hashchange", route);
  history.replaceState(null, "", location.pathname + location.search); // a fresh load always starts at the main menu
  route();
} catch (error) {
  app.textContent = `${(error as Error).message}. Check your connection and reload.`;
}
