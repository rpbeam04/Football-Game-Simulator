/** One conference's standings from the games so far. */
import { conferenceTable } from "../season/summary.ts";
import { card, h, table } from "./dom.ts";
import { teamName } from "./seasonSession.ts";
import { select, type Ctx } from "./seasonUi.ts";

export function standingsTab(ctx: Ctx): HTMLElement {
  const { session, ui } = ctx;
  const conferences = session.season.alignment.conferences;
  const conference = conferences.find((c) => c.id === ui.conference) ?? conferences[0];
  const division = (team: string) => Object.entries(conference.divisions ?? {}).find(([, members]) => members.includes(team))?.[0] ?? "";
  const rows = conferenceTable(session.season, session.format, conference).map((r) => [
    teamName(session, r.team) + (conference.divisions ? ` (${division(r.team)})` : ""),
    r.conference,
    r.overall,
  ]);
  return h(
    "div",
    {},
    select(conferences.map((c): [string, string] => [c.id, c.name]), conference.id, (v) => { ui.conference = v; ctx.redraw(); }, "Conference"),
    h("p", { className: "muted", style: "margin-top:0.5rem" },
      conference.championship ? "Standings use conference win percentage, then head to head, then margin. The top two (or division winners) meet in the championship game." : "No championship game."),
    card(null, table([["", "Conf", "All"], ...rows])),
  );
}
