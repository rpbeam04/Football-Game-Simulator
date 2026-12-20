/** The poll before any stage: places, records, movement, last week's result and who dropped out. */
import { record, text } from "../season/summary.ts";
import type { GameRecord } from "../season/types.ts";
import { card, h, table } from "./dom.ts";
import { pollName, teamName, type Session } from "./seasonSession.ts";
import { select, type Ctx } from "./seasonUi.ts";

/** "W 31-17 at Ohio State", or "Bye" when the team did not play. */
function lastResult(session: Session, games: GameRecord[], team: string): string {
  const game = games.find((g) => g.home === team || g.away === team);
  if (!game) return "Bye";
  const home = game.home === team;
  const [mine, theirs] = home ? game.score : [game.score[1], game.score[0]];
  const other = teamName(session, home ? game.away : game.home);
  return `${game.winner === "" ? "T" : game.winner === team ? "W" : "L"} ${mine}-${theirs} ${home || game.neutral ? "vs" : "at"} ${other}`;
}

export function pollsTab(ctx: Ctx): HTMLElement {
  const { session, ui } = ctx;
  const { polls, records } = session.season;
  const size = session.league === "nfl" ? 32 : 25; // the NFL ranks every team
  const index = Math.min(ui.poll ?? polls.length - 1, polls.length - 1);
  const poll = polls[index];
  const before = (polls[index - 1] ?? []).slice(0, size);
  const earlier = new Map(before.map((t, i) => [t, i + 1]));
  const played = records.filter((r) => r.round < index);
  const lastWeek = records.filter((r) => r.round === index - 1);

  const move = (team: string, place: number): string | HTMLElement => {
    if (index === 0) return "";
    const was = earlier.get(team);
    if (was === undefined || was === place) return was === undefined ? "new" : "-";
    return h("span", { className: `change ${was > place ? "up" : "down"}` }, was > place ? `▲${was - place}` : `▼${place - was}`);
  };
  const rows = poll.slice(0, size).map((team, i) => {
    return [i + 1, teamName(session, team), text(record(played, team)), move(team, i + 1), index === 0 ? "" : lastResult(session, lastWeek, team)];
  });
  const header = ["", "Team", "Record", "Move", ...(index === 0 ? [] : ["Last week"])];

  const top25 = new Set(poll.slice(0, size));
  const dropped = before.filter((t) => !top25.has(t)).map((team) => {
    return [teamName(session, team), text(record(played, team)), `was ${earlier.get(team)}`, lastResult(session, lastWeek, team), `now ${poll.indexOf(team) + 1}`];
  });

  const polls_: [string, string][] = polls.map((_, i) => [String(i), pollName(session, i)]);
  return h(
    "div",
    {},
    h("div", { className: "filters" },
      select(polls_, String(index), (v) => { ui.poll = Number(v); ctx.redraw(); }, "Poll week"),
      select([["ap", session.league === "nfl" ? "Power ranking (model)" : "AP-style poll (model)"]], "ap", () => {}, "Poll")),
    card(null, table([header, ...(index === 0 ? rows.map((r) => r.slice(0, 4)) : rows)])),
    ...(dropped.length ? [card(session.league === "nfl" ? "Dropped out of the top 32" : "Dropped from rankings", table([["Team", "Record", "Was", "Last week", "Now"], ...dropped]))] : []),
  );
}
