/** Every game of one week, best teams first, as boxes in team colors. */
import type { GameRecord, ScheduledGame } from "../season/types.ts";
import { record, text } from "../season/summary.ts";
import { byKickoff } from "../season/broadcast.ts";
import { card, h } from "./dom.ts";
import { gameBox } from "./gameBox.ts";
import { gamesOfStage, ranksBefore } from "./seasonSession.ts";
import { select, type Ctx } from "./seasonUi.ts";

const UNRANKED = 1000; // FCS teams, and anyone the poll has not placed

/** The model's ranking decides the order, all the way down: the better team in the game first, then the other. */
export function sortGames<G extends ScheduledGame>(games: G[], ranks: Map<string, number>): G[] {
  const place = (team: string) => ranks.get(team) ?? UNRANKED;
  return [...games].sort(
    (a, b) =>
      Math.min(place(a.home), place(a.away)) - Math.min(place(b.home), place(b.away)) ||
      Math.max(place(a.home), place(a.away)) - Math.max(place(b.home), place(b.away)) ||
      a.id.localeCompare(b.id),
  );
}

/** Each team's overall record from the games of the weeks up to and including `through`. */
function recordsThrough(records: GameRecord[], through: number): Map<string, string> {
  const played = records.filter((r) => r.round <= through);
  const teams = new Set(played.flatMap((r) => [r.home, r.away]).filter((t) => !t.startsWith("fcs-"))); // their other games are not played here
  return new Map([...teams].map((team) => [team, text(record(played, team))]));
}

export function gamesTab(ctx: Ctx): HTMLElement {
  const { session, ui } = ctx;
  const { season, stages } = session;
  const stage = Math.min(ui.stage, stages.length - 1);
  const upcoming = stage === season.played;
  const ranks = ranksBefore(session, stage);
  const place = (team: string) => ranks.get(team) ?? UNRANKED;
  const conference = (team: string) => session.conferenceOf.get(team);
  // a played week shows the records after its games, the next week the records going into it
  const records = recordsThrough(season.records, upcoming ? stage - 1 : stage);
  for (const team of session.teams.keys()) if (!records.has(team) && !team.startsWith("fcs-")) records.set(team, "0-0");

  const matches = (g: ScheduledGame) =>
    ui.filter === "all" ||
    (ui.filter === "top25" ? place(g.home) <= 25 || place(g.away) <= 25 : conference(g.home) === ui.filter || conference(g.away) === ui.filter);
  const shown = gamesOfStage(session, stage).filter(matches);
  // a league with a TV schedule lists games by kickoff, otherwise the best teams come first
  const games = shown.some((g) => g.broadcast) ? byKickoff(shown) : sortGames(shown, ranks);

  const weeks = stages.slice(0, Math.min(season.played + 1, stages.length)).map((s, i): [string, string] => [
    String(i),
    i === season.played ? `${s.name} (next)` : s.name,
  ]);
  const filters: [string, string][] = [
    ["all", "All games"],
    ...(session.league === "nfl" ? [] : [["top25", "Top 25 teams"] as [string, string]]),
    ...season.alignment.conferences.map((c): [string, string] => [c.id, c.name]),
  ];
  const controls = h(
    "div",
    { className: "filters" },
    select(weeks, String(stage), (v) => { ui.stage = Number(v); ctx.redraw(); }, "Week"),
    select(filters, ui.filter, (v) => { ui.filter = v; ctx.redraw(); }, "Filter"),
  );

  const note = upcoming
    ? ctx.weekly && stage < season.played + 1 && games.length
      ? "Tick the games you want to watch. They play live, one at a time, when you advance the week."
      : ""
    : "Open a game for its stats and play by play.";
  const list = h(
    "div",
    { className: "gamelist" },
    ...games.map((game) =>
      gameBox(game, {
        home: session.teams.get(game.home)!,
        away: session.teams.get(game.away)!,
        ranks,
        records,
        compact: true,
        open: upcoming ? undefined : () => ctx.open(game),
        watch: upcoming && ctx.weekly
          ? { checked: ui.watch.has(game.id), change: (on) => (on ? ui.watch.add(game.id) : ui.watch.delete(game.id)) }
          : undefined,
      }),
    ),
  );

  const out: HTMLElement[] = [controls];
  if (note) out.push(h("p", { className: "muted" }, note));
  if (!upcoming && season.played < stages.length) {
    out.push(
      h("button", { style: "margin-bottom:0.75rem", onclick: () => { ui.stage = season.played; ctx.redraw(); } },
        `Next: ${stages[season.played].name}${ctx.weekly ? ", choose games to watch" : ""}`),
    );
  }
  out.push(games.length ? list : card(null, h("p", { className: "muted" }, "No games match.")));
  return h("div", {}, ...out);
}

export type { GameRecord };
