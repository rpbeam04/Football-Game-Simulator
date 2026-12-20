/** Many seasons: how often each team wins the title, finishes ranked, and what records to expect. */
import { mergeAggregates, emptyAggregate, type Aggregate } from "../season/aggregate.ts";
import { POSTSEASONS, type PostseasonKey } from "../season/postseason.ts";
import { card, h, table } from "./dom.ts";
import { manySeasonsCard } from "./share/cards.ts";
import { shareButton } from "./share/shareButton.ts";
import type { ManyJob, ManyMessage } from "./manyWorker.ts";
import type { SeasonSetup } from "./seasonSession.ts";
import { select } from "./seasonUi.ts";

export interface ManyOptions {
  seed: string;
  count: number;
  postseason: PostseasonKey;
}

const percent = (part: number, whole: number) => `${((100 * part) / whole).toFixed(1)}%`;

/** Returns a function that stops the run. */
export function showManySeasons(root: HTMLElement, setup: SeasonSetup, options: ManyOptions, exit: () => void): () => void {
  const names = new Map(setup.teams.map((t) => [t.id, t.name]));
  const name = (id: string) => names.get(id) ?? id;
  const nfl = setup.league === "nfl";
    const workers: Worker[] = [];
  const started = Date.now();

  const bar = h("span");
  const status = h("p", { className: "muted" }, `Simulating ${options.count.toLocaleString()} seasons…`);
  const results = h("div");
  root.append(
    h("div", { className: "seasonhead" }, h("p", { className: "muted" }, `${setup.data.season} season × ${options.count.toLocaleString()} · seed ${options.seed}`), h("button", { onclick: () => { stop(); exit(); } }, "New simulation")),
    status,
    h("div", { className: "progress" }, bar),
    results,
  );

  const count = Math.max(1, Math.min(options.count, (navigator.hardwareConcurrency || 4) - 1, 8));
  const chunks: string[][] = Array.from({ length: count }, () => []);
  for (let i = 0; i < options.count; i++) chunks[i % count].push(`${options.seed}:${i}`);

  let done = 0;
  let total = emptyAggregate();
  let finished = 0;
  for (const seeds of chunks) {
    const worker = new Worker(new URL("./manyWorker.js", import.meta.url), { type: "module" });
    workers.push(worker);
    worker.onmessage = (message: MessageEvent<ManyMessage>) => {
      if ("progress" in message.data) {
        done += message.data.progress;
        bar.style.width = `${(100 * done) / options.count}%`;
      } else {
        total = mergeAggregates(total, message.data.aggregate);
        worker.terminate();
        if (++finished === chunks.length) {
          status.textContent = `${options.count.toLocaleString()} seasons in ${((Date.now() - started) / 1000).toFixed(0)} seconds`;
          bar.parentElement!.hidden = true;
          const picture = shareButton(() => manySeasonsCard(total, { teams: new Map(setup.teams.map((t) => [t.id, t])), year: setup.data.season, format: nfl ? "NFL playoff" : POSTSEASONS.find(([k]) => k === options.postseason)![1], seed: options.seed, league: setup.league }), `${setup.data.season}-seasons`);
          results.replaceChildren(...show(total), picture);
        }
      }
    };
    worker.onerror = () => (status.textContent = "The simulation failed to run in this browser.");
    const job: ManyJob = { teams: setup.teams, fcsProfile: setup.fcsProfile, data: setup.data, config: setup.config, league: setup.league, ranking: setup.ranking, kalman: setup.kalman, seeds, postseason: options.postseason };
    worker.postMessage(job);
  }
  function stop(): void {
    workers.forEach((w) => w.terminate());
  }

  function show(a: Aggregate): HTMLElement[] {
    const n = a.seasons;
    const champions = Object.keys(a.playoff)
      .sort((x, y) => (a.champion[y] ?? 0) - (a.champion[x] ?? 0) || (a.finalist[y] ?? 0) - (a.finalist[x] ?? 0) || (a.playoff[y] ?? 0) - (a.playoff[x] ?? 0))
      .slice(0, 25);
    const top25 = Object.entries(a.top25)
      .sort((x, y) => y[1].seasons - x[1].seasons || x[1].places / x[1].seasons - y[1].places / y[1].seasons)
      .slice(0, 40);

    const conferences = setup.data.alignment.conferences;
    const standings = h("div");
    const picker = select(conferences.map((c): [string, string] => [c.id, c.name]), conferences[0].id, drawStandings, "Conference");
    function drawStandings(): void {
      const conference = conferences.find((c) => c.id === picker.value)!;
      const rows = conference.teams
        .map((team) => ({ team, r: a.records[team] ?? [0, 0, 0, 0] }))
        .sort((x, y) => y.r[0] - x.r[0] || y.r[2] - x.r[2])
        .map(({ team, r }) => [
          name(team),
          `${(r[0] / n).toFixed(1)}-${(r[1] / n).toFixed(1)}`,
          `${(r[2] / n).toFixed(1)}-${(r[3] / n).toFixed(1)}`,
          conference.championship || nfl ? percent(a.conferenceChampion[team] ?? 0, n) : "-",
          ...(nfl ? [] : [percent(a.top25[team]?.seasons ?? 0, n)]),
        ]);
      standings.replaceChildren(table([nfl ? ["", "Record", "Conf", "Conference title"] : ["", "Record", "Conf", "Title game win", "Top 25"], ...rows]));
    }
    drawStandings();

    return [
      card(
        nfl ? "Super Bowl" : "National championship",
        table([["", "Champion", "Final", "Playoff"], ...champions.map((t) => [name(t), percent(a.champion[t] ?? 0, n), percent((a.champion[t] ?? 0) + (a.finalist[t] ?? 0), n), percent(a.playoff[t] ?? 0, n)])]),
      ),
      ...(nfl ? [] : [
      card(
        "Final top 25 (the poll that seeds the playoff)",
        table([["", "Top 25", "Top 10", "Avg. place"], ...top25.map(([t, l]) => [name(t), percent(l.seasons, n), percent(l.top10, n), (l.places / l.seasons).toFixed(1)])]),
      ),
      ]),
      card("Conference standings, average records", picker, standings),
    ];
  }
  return stop;
}
