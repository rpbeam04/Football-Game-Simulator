/** Team statistics: national and conference rankings by category, and one team's numbers. */
import { CATEGORIES, rankTeams, teamTotals, type Category, type Totals } from "../season/stats.ts";
import { card, h, table } from "./dom.ts";
import { teamName } from "./seasonSession.ts";
import { select, type Ctx } from "./seasonUi.ts";

const MODES = [["national", "National"], ["conference", "Conference"], ["team", "Team"]] as const;

export function statsTab(ctx: Ctx): HTMLElement {
  const { session, ui } = ctx;
  const { season } = session;
  const totals = teamTotals(season.records);
  const fbs = [...session.conferenceOf.keys(), ...season.alignment.independents];
  const category = CATEGORIES.find((c) => c.id === ui.category) ?? CATEGORIES[0];
  const format = (value: number, c: Category) => value.toFixed(c.decimals);

  const modes = h("div", { className: "sub" }, ...MODES.map(([id, label]) =>
    h("button", { className: ui.statsMode === id ? "active" : "", onclick: () => { ui.statsMode = id; ctx.redraw(); } }, label)));
  const out: HTMLElement[] = [modes];

  if (!totals.size) return h("div", {}, modes, h("p", { className: "muted" }, "Statistics appear once games have been played."));

  const picker = h("select", { ariaLabel: "Category" });
  for (const group of ["Offense", "Defense", "Other"] as const) {
    picker.append(h("optgroup", { label: group }, ...CATEGORIES.filter((c) => c.group === group).map((c) => h("option", { value: c.id }, c.label))));
  }
  picker.value = category.id;
  picker.onchange = () => { ui.category = picker.value; ctx.redraw(); };

  if (ui.statsMode === "team") {
    const team = fbs.includes(ui.team) ? ui.team : fbs[0];
    const names = fbs.map((t): [string, string] => [t, teamName(session, t)]).sort((a, b) => a[1].localeCompare(b[1]));
    const line = totals.get(team);
    out.push(select(names, team, (v) => { ui.team = v; ctx.redraw(); }, "Team"));
    if (!line) out.push(h("p", { className: "muted" }, "No games played yet."));
    else {
      const rank = (c: Category) => rankTeams(totals, c, fbs).findIndex((r) => r.team === team) + 1;
      out.push(
        card(null, table([["", "Per game", "Rank"], ...CATEGORIES.map((c) => [c.label.replace(/ \(.*\)/, ""), format(c.value(line as Totals), c), `${rank(c)}`])])),
        h("p", { className: "muted" }, `${line.games} games. Player statistics will appear when individual players are modeled.`),
      );
    }
    return h("div", {}, ...out);
  }

  const conferences = season.alignment.conferences;
  let teams = fbs;
  if (ui.statsMode === "conference") {
    const conference = conferences.find((c) => c.id === ui.conference) ?? conferences[0];
    teams = conference.teams;
    out.push(select(conferences.map((c): [string, string] => [c.id, c.name]), conference.id, (v) => { ui.conference = v; ctx.redraw(); }, "Conference"));
  }
  out.push(picker);
  const ranked = rankTeams(totals, category, teams);
  const shown = ui.statsMode === "national" && !ui.showAll ? ranked.slice(0, 25) : ranked;
  out.push(card(null, table([["", "Team", category.label.replace(/.*\((.*)\)/, "$1")], ...shown.map((r, i) => [i + 1, teamName(session, r.team), format(r.value, category)])])));
  if (ui.statsMode === "national" && ranked.length > 25) {
    out.push(h("button", { onclick: () => { ui.showAll = !ui.showAll; ctx.redraw(); } }, ui.showAll ? "Show top 25" : `Show all ${ranked.length} teams`));
  }
  return h("div", {}, ...out);
}
