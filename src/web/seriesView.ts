/** Many games of one matchup: how often each side wins and how the results spread. */
import type { SeriesResult } from "../engine/series.ts";
import type { Team } from "../engine/types.ts";
import { statLines } from "../text/stats.ts";
import { card, h, table, teamColor } from "./dom.ts";
import { seriesCard } from "./share/cards.ts";
import { shareButton } from "./share/shareButton.ts";
import type { SeriesJob } from "./worker.ts";

const BIN = 7;
const TOP_MARGIN_BIN = 6; // 43 points and up
const TOP_POINTS_BIN = 8; // 56 points and up

interface Bar {
  label: string;
  share: number;
  color: string;
}

/** Horizontal bars, each labeled with its value. `scale` is the share that fills a row. */
function barChart(bars: Bar[], scale: number): HTMLElement {
  return h(
    "div",
    {},
    ...bars.map((bar) =>
      h(
        "div",
        { className: "bar" },
        h("span", {}, bar.label),
        h("span", { className: "track" }, h("span", { className: "fill", style: `width:${(100 * bar.share) / scale}%;background:${bar.color}` })),
        h("span", { className: "value" }, `${(100 * bar.share).toFixed(1)}%`),
      ),
    ),
  );
}

/** Share of values falling in each bin of 7, with everything past the top bin folded into it. */
function binned(values: number[], lowest: number, top: number): number[] {
  const counts = Array.from({ length: top + 1 }, () => 0);
  for (const v of values) counts[Math.min(Math.floor((v - lowest) / BIN), top)] += 1;
  return counts.map((c) => (values.length ? c / values.length : 0));
}

function binLabel(index: number, lowest: number, top: number): string {
  const from = lowest + index * BIN;
  return index === top ? `${from}+` : `${from}-${from + BIN - 1}`;
}

/** Winning margins: the home team's biggest wins at the top, the visitor's at the bottom. */
function marginChart(teams: [Team, Team], result: SeriesResult, colors: string[]): HTMLElement {
  const margins = result.scores.map(([home, away]) => home - away);
  const sides = [0, 1].map((side) => {
    const wins = margins.map((m) => (side === 0 ? m : -m)).filter((m) => m > 0);
    return binned(wins, 1, TOP_MARGIN_BIN).map((share, i) => ({
      label: `${teams[side].abbr} ${binLabel(i, 1, TOP_MARGIN_BIN)}`,
      share: (share * wins.length) / margins.length, // of all games, not of this team's wins
      color: colors[side],
    }));
  });
  const bars = [...sides[0].reverse(), ...sides[1]];
  return barChart(bars, Math.max(...bars.map((b) => b.share)));
}

function pointsCharts(teams: [Team, Team], result: SeriesResult, colors: string[]): HTMLElement {
  const shares = [0, 1].map((side) => binned(result.scores.map((s) => s[side]), 0, TOP_POINTS_BIN));
  const scale = Math.max(...shares.flat());
  return h(
    "div",
    { className: "pair" },
    ...[1, 0].map((side) =>
      h(
        "div",
        {},
        h("h2", {}, teams[side].name),
        barChart(shares[side].map((share, i) => ({ label: binLabel(i, 0, TOP_POINTS_BIN), share, color: colors[side] })), scale),
      ),
    ),
  );
}

/** `remainder`: the games started mid-game, so team stats cover only the rest of the game and are left out. */
function results(teams: [Team, Team], result: SeriesResult, remainder = false): HTMLElement[] {
  const [home, away] = teams;
  const n = result.games;
  const homeColor = teamColor(home);
  // two teams in the same color would be unreadable side by side
  const colors = [homeColor, teamColor(away) === homeColor ? "#8a8a8a" : teamColor(away)];
  const percent = (count: number) => `${((100 * count) / n).toFixed(1)}%`;

  const margins = result.scores.map(([h, a]) => h - a).sort((a, b) => a - b);
  const median = (margins[Math.floor((n - 1) / 2)] + margins[Math.ceil((n - 1) / 2)]) / 2;
  const close = margins.filter((m) => Math.abs(m) <= 8).length;
  const leader = median === 0 ? "Even" : `${(median > 0 ? home : away).abbr} by ${Math.abs(median)}`;

  const tile = (label: string, value: string, extra: Record<string, unknown> = {}) =>
    h("div", { className: "tile", ...extra }, h("span", { className: "muted" }, label), h("b", {}, value));
  const winner = (side: 0 | 1) =>
    tile(`${teams[side].abbr} wins`, percent(result.wins[side]), { className: "tile team", style: `border-top-color:${colors[side]}` });
  const score = (side: 0 | 1) => result.average[side].points.toFixed(1);

  return [
    h("div", { className: "tiles" }, winner(1), winner(0), tile("Median margin", leader), tile(remainder ? "Average final score" : "Average score", `${score(1)}-${score(0)}`)),
    card(
      "Winning margin",
      h("p", { className: "muted" }, `${percent(close)} decided by 8 or fewer · ${percent(result.overtimeGames)} went to overtime`),
      marginChart(teams, result, colors),
    ),
    card("Points scored", pointsCharts(teams, result, colors)),
    ...(remainder ? [] : [card(
      "Average team stats",
      table([["", away.abbr, home.abbr], ...statLines(1).map(([label, pick]) => [label, pick(result.average[1]), pick(result.average[0])])]),
    )]),
  ];
}

/** Returns a function that cancels the run. */
export function showSeries(root: HTMLElement, job: SeriesJob): () => void {
  const teams: [Team, Team] = [job.home, job.away];
  const where = job.neutralSite ? "neutral field" : `at ${job.home.name}`;
  const status = h("p", { className: "muted" }, `Simulating ${job.games.toLocaleString()} games…`);
  root.append(...(job.start ? [] : [h("h1", {}, `${job.away.name} vs ${job.home.name}`)]), status);

  const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  worker.onmessage = (message: MessageEvent<SeriesResult>) => {
    status.textContent = `${job.games.toLocaleString()} games · ${where} · seed ${job.seed}`;
    root.append(shareButton(() => seriesCard({ teams, result: message.data, neutralSite: job.neutralSite, seed: job.seed, start: job.start }), job.start ? "situation" : `${job.away.abbr}-at-${job.home.abbr}`), ...results(teams, message.data, !!job.start));
    worker.terminate();
  };
  worker.onerror = () => (status.textContent = "The simulation failed to run in this browser.");
  worker.postMessage(job);
  return () => worker.terminate();
}
