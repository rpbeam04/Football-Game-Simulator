/** One conference's standings from the games so far. */
import { conferenceTable } from "../season/summary.ts";
import { card, h, table } from "./dom.ts";
import { teamName } from "./seasonSession.ts";
import { select, type Ctx } from "./seasonUi.ts";

export function standingsTab(ctx: Ctx): HTMLElement {
  const { session, ui } = ctx;
  const conferences = session.season.alignment.conferences;
  const conference = conferences.find((c) => c.id === ui.conference) ?? conferences[0];
  const standings = conferenceTable(session.season, session.format, conference);
  // a conference with divisions gets one table per division, each in conference order; otherwise one table
  const groups = conference.divisions ? Object.keys(conference.divisions).sort() : [""];
  const tables = groups.map((name) => {
    const rows = standings.filter((r) => r.division === name).map((r) => (name ? [teamName(session, r.team), r.conference, r.inDivision, r.overall] : [teamName(session, r.team), r.conference, r.overall]));
    return card(name ? `${name} division` : null, table([name ? ["", "Conf", "Div", "All"] : ["", "Conf", "All"], ...rows]));
  });
  return h(
    "div",
    {},
    select(conferences.map((c): [string, string] => [c.id, c.name]), conference.id, (v) => { ui.conference = v; ctx.redraw(); }, "Conference"),
    h("p", { className: "muted", style: "margin-top:0.5rem" },
      session.league === "nfl"
        ? "Teams are ordered by the NFL tiebreakers (head to head, division record, common games, conference record, strength of victory and schedule, net points). The four division winners are seeded first."
        : conference.championship ? `Standings use conference win percentage, then head to head, then margin. ${conference.divisions ? "The division winners" : "The top two"} meet in the championship game.` : "No championship game."),
    h("div", { className: "cardgrid" }, ...tables),
  );
}
