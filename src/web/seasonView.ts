/** The season page (beta): the real 2026 schedule, conference titles and the playoff, simulated. */
import type { Config, Team } from "../engine/types.ts";
import { realFormat2026 } from "../season/format.ts";
import type { ApParams } from "../season/rankings.ts";
import { champion, conferenceTable, topOfPoll } from "../season/summary.ts";
import type { GameRecord, SeasonData, SeasonFormat, SeasonState } from "../season/types.ts";
import { card, h, table } from "./dom.ts";
import type { SeasonJob } from "./seasonWorker.ts";

export interface SeasonSetup {
  teams: Team[];
  fcsProfile: Team;
  data: SeasonData;
  config: Config;
  ranking: ApParams;
}

const ROUNDS = [
  ["cfp-first-round", "First round"],
  ["cfp-quarterfinals", "Quarterfinals"],
  ["cfp-semifinals", "Semifinals"],
  ["cfp-final", "National championship"],
] as const;

export function showSeason(root: HTMLElement, setup: SeasonSetup): () => void {
  const format = realFormat2026(setup.data.schedule, setup.ranking);
  const names = new Map(setup.teams.map((t) => [t.id, t]));
  for (const { id, name } of setup.data.fcs) names.set(id, { ...setup.fcsProfile, id, name, abbr: "FCS" });
  const name = (id: string) => names.get(id)!.name;

  const seed = h("input", { type: "text", placeholder: "Random" });
  const status = h("p", { className: "muted" });
  const output = h("div");
  let worker: Worker | null = null;
  const run = h("button", { className: "primary" }, "Simulate season");

  const start = () => {
    worker?.terminate();
    const used = seed.value.trim() || String(Math.floor(Math.random() * 1e9));
    output.replaceChildren();
    status.textContent = "Simulating the season…";
    run.disabled = true;
    worker = new Worker(new URL("./seasonWorker.js", import.meta.url), { type: "module" });
    worker.onmessage = (message: MessageEvent<SeasonState>) => {
      status.textContent = `${setup.data.season} season · seed ${used}`;
      output.replaceChildren(...results(message.data, format, name, setup.teams));
      run.disabled = false;
      worker?.terminate();
    };
    worker.onerror = () => {
      status.textContent = "The simulation failed to run in this browser.";
      run.disabled = false;
    };
    const job: SeasonJob = { teams: setup.teams, fcsProfile: setup.fcsProfile, data: setup.data, config: setup.config, ranking: setup.ranking, seed: used };
    worker.postMessage(job);
  };
  run.onclick = start;

  root.append(
    h("h1", {}, `${setup.data.season} season (beta)`),
    h(
      "p",
      { className: "muted" },
      "Beta. Plays the real schedule with simulated results, then conference championships and the 12-team playoff. " +
        "The rankings imitate the AP poll, standings use simple tiebreakers, and bowls outside the playoff are not played yet.",
    ),
    card(null, h("details", {}, h("summary", { className: "muted" }, "Replay a seed"), seed), run),
    status,
    output,
  );
  return () => worker?.terminate();
}

function results(season: SeasonState, format: SeasonFormat, name: (id: string) => string, teams: Team[]): HTMLElement[] {
  const byId = new Map(teams.map((t) => [t.id, t]));
  const winner = champion(season)!;
  const gameLine = (r: GameRecord) => {
    const [home, away] = [r.home, r.away];
    const part = (team: string, points: number) => h("span", { className: r.winner === team ? "won" : "" }, `${name(team)} ${points}`);
    return h("li", {}, part(away, r.score[1]), r.neutral ? " vs " : " at ", part(home, r.score[0]), r.label ? h("small", {}, r.label) : null);
  };
  const stage = (id: string) => season.records.filter((r) => r.stage === id);

  const champions = h("div", { className: "tiles" }, h("div", { className: "tile team", style: `border-top-color:${byId.get(winner)!.color}` }, h("span", { className: "muted" }, "National champion"), h("b", {}, name(winner))));

  // conference standings and any one team's season
  const conferences = season.alignment.conferences;
  const picker = h("select", { ariaLabel: "Conference" }, ...conferences.map((c) => h("option", { value: c.id }, c.name)));
  const standings = h("div");
  const drawStandings = () => {
    const conference = conferences.find((c) => c.id === picker.value)!;
    standings.replaceChildren(
      table([["", "Conf", "All"], ...conferenceTable(season, format, conference).map((r) => [name(r.team), r.conference, r.overall])]),
    );
  };
  picker.onchange = drawStandings;
  drawStandings();

  const pickTeam = h("select", { ariaLabel: "Team" }, ...teams.map((t) => h("option", { value: t.id }, t.name)));
  const schedule = h("div");
  const drawSchedule = () => {
    const team = pickTeam.value;
    const games = season.records.filter((r) => r.home === team || r.away === team);
    schedule.replaceChildren(
      table([
        ["Game", "Opponent", "Result"],
        ...games.map((r, i) => {
          const home = r.home === team;
          const [own, other] = home ? [r.score[0], r.score[1]] : [r.score[1], r.score[0]];
          const where = home || r.neutral ? "vs" : "at";
          return [r.label ?? String(i + 1), `${where} ${name(home ? r.away : r.home)}`, `${r.winner === team ? "W" : "L"} ${own}-${other}`];
        }),
      ]),
    );
  };
  pickTeam.onchange = drawSchedule;
  drawSchedule();

  return [
    champions,
    card("Playoff", ...ROUNDS.map(([id, title]) => h("div", {}, h("h3", {}, title), h("ul", { className: "games" }, ...stage(id).map(gameLine))))),
    card("Conference championships", h("ul", { className: "games" }, ...stage("championships").map(gameLine))),
    card(
      "Poll going into the playoff",
      table([["", "Team", "Record"], ...topOfPoll(season).map((r) => [r.rank, name(r.team), r.record])]),
    ),
    card("Conference standings", picker, standings),
    card("A team's season", pickTeam, schedule),
  ];
}
