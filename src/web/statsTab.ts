/** Team statistics: national and conference rankings by category, and one team's numbers. */
import { shortName } from "../players/attribute.ts";
import { leaders, PLAYER_CATEGORIES, playerTotals } from "../season/playerStats.ts";
import { CATEGORIES, rankTeams, teamTotals, type Category, type Totals } from "../season/stats.ts";
import { card, h, table } from "./dom.ts";
import { teamName } from "./seasonSession.ts";
import { select, type Ctx } from "./seasonUi.ts";

const MODES = [["national", "National"], ["conference", "Conference"], ["team", "Team"], ["players", "Players"]] as const;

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

  if (ui.statsMode === "players") {
    const players = playerTotals(season.records);
    if (!players.size) return h("div", {}, modes, h("p", { className: "muted" }, "Player statistics appear once games have been played with real players (2026 and 2011)."));
    const pick = PLAYER_CATEGORIES.find((c) => c.id === ui.playerCategory) ?? PLAYER_CATEGORIES[0];
    const chooser = h("select", { ariaLabel: "Player category" }, ...PLAYER_CATEGORIES.map((c) => h("option", { value: c.id }, c.label)));
    chooser.value = pick.id;
    chooser.onchange = () => { ui.playerCategory = chooser.value; ctx.redraw(); };
    const rows = leaders(players, pick).map((p, i) => [i + 1, `${shortName(p.name)} (${p.position})`, teamName(session, p.team!), ...pick.columns.map(([, value]) => value(p))]);
    return h("div", {}, modes, chooser, card(null, table([["", "Player", "Team", ...pick.columns.map(([header]) => header)], ...rows])));
  }

  const teamPlayers = (team: string): HTMLElement[] => {
    const lines = playerTotals(season.records).get(team);
    if (!lines) return [];
    return PLAYER_CATEGORIES.filter((c) => ["passYards", "rushYards", "receivingYards", "tackles"].includes(c.id)).map((c) => {
      const best = leaders(new Map([[team, lines]]), c, undefined, 5);
      return card(c.label, table([["Player", ...c.columns.map(([header]) => header)], ...best.map((p) => [`${shortName(p.name)} (${p.position})`, ...c.columns.map(([, value]) => value(p))])]));
    });
  };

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
        h("p", { className: "muted" }, `${line.games} games.`),
        ...teamPlayers(team),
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
