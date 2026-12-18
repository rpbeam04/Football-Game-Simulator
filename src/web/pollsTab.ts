/** The poll before any stage: places, records and movement. */
import { card, h, table } from "./dom.ts";
import { pollName, teamName } from "./seasonSession.ts";
import { select, type Ctx } from "./seasonUi.ts";
import { record } from "../season/summary.ts";

export function pollsTab(ctx: Ctx): HTMLElement {
  const { session, ui } = ctx;
  const { polls, records } = session.season;
  const index = Math.min(ui.poll, polls.length - 1);
  const poll = polls[index];
  const earlier = new Map((polls[index - 1] ?? []).slice(0, 25).map((t, i) => [t, i + 1]));
  const played = records.filter((r) => r.round < index);

  const move = (team: string, place: number) => {
    if (index === 0) return "";
    const before = earlier.get(team);
    if (before === undefined) return "new";
    return before === place ? "-" : before > place ? `▲${before - place}` : `▼${place - before}`;
  };
  const rows = poll.slice(0, 25).map((team, i) => {
    const { wins, losses } = record(played, team);
    return [i + 1, teamName(session, team), `${wins}-${losses}`, move(team, i + 1)];
  });

  const polls_: [string, string][] = polls.map((_, i) => [String(i), pollName(session, i)]);
  return h(
    "div",
    {},
    h("div", { className: "filters" },
      select(polls_, String(index), (v) => { ui.poll = Number(v); ctx.redraw(); }, "Poll week"),
      select([["ap", "AP-style poll (model)"]], "ap", () => {}, "Poll")),
    card(null, table([["", "Team", "Record", "Move"], ...rows])),
  );
}
