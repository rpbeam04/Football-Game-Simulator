/** The web front end: menu, matchup setup and navigation. The engine does the rest. */
import type { Config, LeagueId, Team } from "../engine/types.ts";
import type { PlayerFile } from "../players/types.ts";
import { rulesInForce } from "../data/rules.ts";
import { card, h, logo, setLogos } from "./dom.ts";
import { showGame } from "./gameView.ts";
import { showRatings, type RatingsFile } from "./ratingsView.ts";
import { kalmanParams } from "../season/kalman.ts";
import { showSeason } from "./seasonView.ts";
import { showSituation } from "./situationView.ts";
import { showSeries } from "./seriesView.ts";
import { readSetting, saveSetting } from "./storage.ts";
import { textSizeButtons } from "./textSize.ts";

const SEASON = 2026;
/** What differs between the leagues: where the files are (npm run build:web copies them) and which seasons can be played. */
const LEAGUES = {
  cfb: {
    name: "College football", dir: "data/", logos: "logos/", darkLogos: true, teamFile: (year: number) => `teams/fbs-${year}.json`,
    /** seasons the Season page can play, newest first */
    years: [2026, 2025, 2024, 2021, 2016, 2011, 2007, 2005], first: "back to 2005",
    matchup: { home: "texas", away: "boise-state" }, dynasty: "Dynasty",
  },
  nfl: {
    name: "NFL", dir: "data/nfl/", logos: "logos/nfl/", darkLogos: true, teamFile: (year: number) => `teams/nfl-${year}.json`,
    years: [2026, 2025, 2024, 2023, 2018, 2013, 2007, 2002], first: "2002 to 2026, a season from each era",
    matchup: { home: "kansas-city-chiefs", away: "buffalo-bills" }, dynasty: "Franchise",
  },
};
let league: LeagueId = readSetting("league") === "nfl" ? "nfl" : "cfb";
const here = () => LEAGUES[league];
const MAX_GAMES = 10_000;

const app = document.getElementById("app")!;
document.querySelector("header")!.append(textSizeButtons());
let config: Config;
let teams: Team[];
let ratings: RatingsFile;
let fcsProfile: Team;
/** remembered while the page is open */
const setup = { ...LEAGUES[league].matchup, neutralSite: false, live: false, many: false, games: 1000, seed: "" };
let stopCurrent = () => {};
let seasonYear = SEASON;

async function fetchJson(path: string) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Could not load ${path}`);
  return response.json();
}

/** A year's player names, or nothing when that year has none (the page then uses team names). */
const playerFiles = new Map<string, Promise<PlayerFile | undefined>>();
function loadPlayers(year: number): Promise<PlayerFile | undefined> {
  const path = `${here().dir}players/${year}.json`;
  if (!playerFiles.has(path)) playerFiles.set(path, fetchJson(path).catch(() => undefined));
  return playerFiles.get(path)!;
}

function menu(): void {
  const item = (title: string, text: string, open?: () => void) =>
    h("button", { onclick: open, disabled: !open }, h("strong", {}, title), h("span", { className: "muted" }, text));
  const leagues = (Object.keys(LEAGUES) as LeagueId[]).map((id) =>
    h("button", { className: id === league ? "active" : "", onclick: () => void switchLeague(id) }, LEAGUES[id].name));
  app.append(
    h(
      "div",
      { className: "menu" },
      h("div", { className: "row modes", style: "margin-bottom:0.75rem" }, ...leagues),
      h("h1", {}, "Main menu"),
      item("Game", "Simulate one matchup, once or many times", () => (location.hash = "#/game")),
      item("Power ratings", "Every team against an average one", () => (location.hash = "#/ratings")),
      item("Season (beta)", `Beta: a real schedule (${here().first}), ${league === "nfl" ? "division titles and the playoff" : "conference titles and playoff"}, simulated`, () => (location.hash = "#/season")),
      item(here().dynasty, "Coming soon"),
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
  const { dir, teamFile } = here();
  const season_ = league;
  Promise.all([
    loadPlayers(year),
    fetchJson(`${dir}seasons/${year}.json`), season_ === "cfb" ? fetchJson("data/ranking.json") : undefined, fetchJson(`${dir}kalman.json`),
    fetchJson(`${dir}league-${year}.json`), fetchJson(dir + teamFile(year)),
    ...(season_ === "nfl" ? [fetchJson(`${dir}rules.json`), fetchJson(`${dir}context-${year}.json`).catch(() => config.context), fetchJson(`${dir}broadcast.json`), fetchJson(`${dir}availability.json`), fetchJson(`${dir}lategame.json`)] : []),
  ]).then(
    ([players, file, ranking, kalman, league_, teamFile_, rules, context, broadcast, availability, lateGame]) => {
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
      const yearConfig: Config = { league: league_, tuning: config.tuning, context: context ?? config.context, ...(rules ? { rules: rulesInForce(rules.eras, year) } : {}), ...(availability ? { availability } : {}), ...(lateGame ? { lateGame } : {}) };
      const changeYear = (next: number) => {
        seasonYear = next;
        route();
      };
      stop = showSeason(app, {
        teams: teamFile_.teams as Team[], fcsProfile: teamFile_.fcs, data, config: yearConfig, league: season_, ranking, broadcast, kalman: kalmanParams(kalman),
        years: here().years, changeYear, players,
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
  else if (location.hash === "#/situation") stopCurrent = showSituation(app, teams, config, here().matchup);
  else menu();
  window.scrollTo(0, 0);
}

/** Loads the files every page of a league needs. */
async function loadLeague(): Promise<void> {
  const { dir, teamFile, logos, darkLogos } = here();
  const [leagueFile, tuning, context, file, rated] = await Promise.all([
    fetchJson(`${dir}league-${SEASON}.json`),
    fetchJson(`${dir}tuning.json`),
    fetchJson(`${dir}context.json`),
    fetchJson(dir + teamFile(SEASON)),
    fetchJson(`${dir}ratings-${SEASON}.json`),
  ]);
  config = { league: leagueFile, tuning, context, ...(league === "nfl" ? { rules: rulesInForce((await fetchJson(`${dir}rules.json`)).eras, SEASON) } : {}) };
  ratings = rated;
  teams = (file.teams as Team[]).sort((a, b) => a.name.localeCompare(b.name));
  fcsProfile = file.fcs;
  setLogos(logos, darkLogos);
  document.body.dataset.league = league; // the stylesheet sizes the NFL's wide logos separately
}

async function switchLeague(next: LeagueId): Promise<void> {
  if (next === league) return;
  league = next;
  saveSetting("league", league);
  Object.assign(setup, LEAGUES[league].matchup);
  seasonYear = SEASON;
  try {
    await loadLeague();
    route();
  } catch (error) {
    app.textContent = `${(error as Error).message}. Check your connection and reload.`;
  }
}

try {
  await loadLeague();
  window.addEventListener("hashchange", route);
  history.replaceState(null, "", location.pathname + location.search); // a fresh load always starts at the main menu
  route();
} catch (error) {
  app.textContent = `${(error as Error).message}. Check your connection and reload.`;
}
