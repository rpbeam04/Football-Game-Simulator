/** Put in a game state (score, time, who has the ball) and simulate the rest of the game many times. */
import type { Config, GameStart, Team } from "../engine/types.ts";
import { card, h, logo } from "./dom.ts";
import { showSeries } from "./seriesView.ts";

const GAMES = 5000;

/** remembered while the page is open; sides are 0 = home, 1 = away */
const state = {
  home: "texas", away: "boise-state", neutral: false, score: ["7", "16"], quarter: 3, clock: "15:00",
  ball: "kickoff" as "kickoff" | "scrimmage", team: 0, down: 1, distance: 10, toGoal: 75, timeouts: ["3", "3"], openingReceiver: 1,
};

const number = (value: string, low: number, high: number, fallback: number) => Math.min(Math.max(Math.round(Number(value)) || fallback, low), high);

/** "12:30" or "750" as seconds, or undefined when it is neither. */
function seconds(text: string): number | undefined {
  const [m, s] = text.includes(":") ? text.split(":") : ["0", text];
  const total = Number(m) * 60 + Number(s);
  return Number.isFinite(total) && total >= 0 && total <= 900 ? Math.round(total) : undefined;
}

export function showSituation(root: HTMLElement, teams: Team[], config: Config, matchup: { home: string; away: string }): () => void {
  // teams remembered from the other league are not in this one
  if (!teams.some((t) => t.id === state.home) || !teams.some((t) => t.id === state.away)) Object.assign(state, matchup);
  const byId = (id: string) => teams.find((t) => t.id === id)!;
  let stop = () => {};

  const field = (label: string, control: HTMLElement) => h("label", {}, h("span", { className: "muted" }, label), control);
  const input = (value: string, change: (v: string) => void, type = "text") => {
    const el = h("input", { type, value, inputMode: type === "number" ? "numeric" : "text" });
    el.oninput = () => change(el.value);
    return el;
  };
  const choose = (options: [string, string][], value: string, change: (v: string) => void) => {
    const el = h("select", {}, ...options.map(([v, text]) => h("option", { value: v }, text)));
    el.value = value;
    el.onchange = () => change(el.value);
    return el;
  };

  const picker = (label: string, side: "home" | "away") => {
    const badge = h("span");
    const draw = () => badge.replaceChildren(logo(byId(state[side]), "#ffffff"));
    draw();
    const select = choose(teams.map((t) => [t.id, t.name]), state[side], (v) => { state[side] = v; draw(); refresh(); });
    return h("div", { className: "pick" }, badge, h("label", {}, h("span", { className: "muted" }, label), select));
  };

  const names = () => [byId(state.home).name, byId(state.away).name];
  const sideOptions = (): [string, string][] => names().map((n, i) => [String(i), n]);

  // the parts of the form that depend on other choices are redrawn together
  const dynamic = h("div");
  const refresh = () => {
    const score = [h("div", { className: "row" },
      field(`${names()[0]} score`, input(state.score[0], (v) => (state.score[0] = v), "number")),
      field(`${names()[1]} score`, input(state.score[1], (v) => (state.score[1] = v), "number")))];
    const time = h("div", { className: "row" },
      field("Quarter", choose([["1", "1st"], ["2", "2nd"], ["3", "3rd"], ["4", "4th"]], String(state.quarter), (v) => { state.quarter = Number(v); refresh(); })),
      field("Time left in the quarter (m:ss)", input(state.clock, (v) => (state.clock = v))));
    const ball = choose([["kickoff", "A kickoff"], ["scrimmage", "Offense has the ball"]], state.ball, (v) => { state.ball = v as typeof state.ball; refresh(); });
    const who = choose(sideOptions(), String(state.team), (v) => (state.team = Number(v)));
    const spot = state.ball === "scrimmage"
      ? [h("div", { className: "row" },
          field("Down", choose([1, 2, 3, 4].map((d) => [String(d), String(d)]), String(state.down), (v) => (state.down = Number(v)))),
          field("Yards to go", input(String(state.distance), (v) => (state.distance = number(v, 1, 99, 10)), "number")),
          field("Yards to the goal line", input(String(state.toGoal), (v) => (state.toGoal = number(v, 1, 99, 75)), "number"))),
        h("p", { className: "muted" }, "Yards to the goal line is the distance from the end zone this offense is attacking: 25 is the opponent's 25, 75 is its own 25.")]
      : [];
    const timeouts = h("div", { className: "row" },
      field(`${names()[0]} timeouts left`, choose([0, 1, 2, 3].map((n) => [String(n), String(n)]), state.timeouts[0], (v) => (state.timeouts[0] = v))),
      field(`${names()[1]} timeouts left`, choose([0, 1, 2, 3].map((n) => [String(n), String(n)]), state.timeouts[1], (v) => (state.timeouts[1] = v))));
    const opening = state.quarter <= 2
      ? [field("Received the opening kickoff", choose(sideOptions(), String(state.openingReceiver), (v) => (state.openingReceiver = Number(v))))]
      : [];
    dynamic.replaceChildren(
      card("Score and time", ...score, time, timeouts, ...opening),
      card("Next play", field("The next play is", ball), field(state.ball === "kickoff" ? "Receiving team" : "Team with the ball", who), ...spot),
    );
  };

  const results = h("div");
  const error = h("p", { className: "muted" });
  const run = () => {
    const clock = seconds(state.clock);
    if (clock === undefined) {
      error.textContent = "The time left should look like 15:00, between 0:00 and 15:00.";
      return;
    }
    error.textContent = "";
    stop();
    results.replaceChildren();
    const start: GameStart = {
      quarter: state.quarter,
      clock,
      score: [number(state.score[0], 0, 199, 0), number(state.score[1], 0, 199, 0)],
      timeouts: [number(state.timeouts[0], 0, 3, 3), number(state.timeouts[1], 0, 3, 3)],
      openingReceiver: state.openingReceiver as 0 | 1,
      ...(state.ball === "kickoff"
        ? { kickoff: state.team as 0 | 1 }
        : { ball: { offense: state.team as 0 | 1, down: state.down, distance: Math.min(state.distance, state.toGoal), yardsToGoal: state.toGoal } }),
    };
    stop = showSeries(results, {
      home: byId(state.home), away: byId(state.away), config, games: GAMES, neutralSite: state.neutral,
      seed: String(Math.floor(Math.random() * 1e9)), start,
    });
  };

  const neutral = h("input", { type: "checkbox", checked: state.neutral });
  neutral.onchange = () => (state.neutral = neutral.checked);
  const simulate = h("button", { className: "primary", onclick: run }, "Simulate the rest of the game");
  refresh();
  root.append(
    h("h1", {}, "Situation"),
    h("p", { className: "muted" }, `Enter the state of a game and the model plays out the rest of it ${GAMES.toLocaleString()} times.`),
    card(null, picker("Home", "home"), picker("Away", "away"), h("label", { className: "toggle" }, "Neutral site", neutral)),
    dynamic,
    simulate,
    error,
    results,
  );
  return () => stop();
}
