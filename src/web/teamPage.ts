/** One team: record and standing up top, then its schedule, roster, stats and poll history. */
import { shortName } from "../players/attribute.ts";
import type { PlayerLine } from "../players/types.ts";
import { leaders, PLAYER_CATEGORIES, playerTotals } from "../season/playerStats.ts";
import { CATEGORIES, rankTeams, teamTotals, type Category, type Totals } from "../season/stats.ts";
import { champion, conferenceTable, isRegular, record } from "../season/summary.ts";
import type { GameRecord, ScheduledGame } from "../season/types.ts";
import { card, h, logo, table, teamColor, textOn, type Cell } from "./dom.ts";
import { pollName, teamName, type Session } from "./seasonSession.ts";
import { select, type Ctx, type TeamView } from "./seasonUi.ts";

const VIEWS: [TeamView, string][] = [["schedule", "Schedule"], ["roster", "Roster"], ["stats", "Stats"], ["polls", "Poll history"]];
/** The NFL has no rankings, so its team pages have no poll history. */
const viewsOf = (session: Session) => VIEWS.filter(([id]) => id !== "polls" || session.league === "cfb");

const text = ({ wins, losses }: { wins: number; losses: number }) => `${wins}-${losses}`;
const place = (n: number) => `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10 < 4 ? n % 10 : 0]}`;

/** A team name that opens that team's page. */
export function teamLink(ctx: Ctx, id: string, label?: string): HTMLElement {
  return h("button", { className: "link", onclick: () => ctx.openTeam(id) }, label ?? teamName(ctx.session, id));
}

/** "W 31-17" or "L 10-24" from the team's side, or "" when not played. */
function result(game: ScheduledGame | GameRecord, team: string): string {
  if (!("score" in game)) return "";
  const home = game.home === team;
  const [mine, theirs] = home ? game.score : [game.score[1], game.score[0]];
  return `${game.winner === team ? "W" : "L"} ${mine}-${theirs}`;
}

/** The week's name for a game, from the stage that plays it. */
function stageName(session: Session, game: ScheduledGame): string {
  return session.stages.find((s) => s.id === game.stage)?.name ?? game.stage;
}

function scheduleView(ctx: Ctx, team: string): HTMLElement {
  const { session } = ctx;
  const { season } = session;
  const played = new Map(season.records.map((r) => [r.id, r]));
  // the playoff is not scheduled until it is set, so its games come from the records
  const games = [...season.schedule, ...season.records.filter((r) => !season.schedule.some((g) => g.id === r.id))].filter((g) => g.home === team || g.away === team);
  const order = (g: ScheduledGame) => {
    const i = session.stages.findIndex((s) => s.id === g.stage);
    return i < 0 ? 1000 : i;
  };
  games.sort((a, b) => order(a) - order(b));
  const rows = games.map((g): Cell[] => {
    const game = played.get(g.id) ?? g;
    const other = g.home === team ? g.away : g.home;
    const ranks = session.season.polls[Math.min(order(g), session.season.polls.length - 1)];
    const rank = session.league === "nfl" ? 0 : ranks.indexOf(other) + 1;
    const name = session.teams.has(other) ? (session.conferenceOf.has(other) || season.alignment.independents.includes(other) ? teamLink(ctx, other, `${rank > 0 && rank <= 25 ? `#${rank} ` : ""}${teamName(session, other)}`) : teamName(session, other)) : other;
    const where = g.neutral ? "vs" : g.home === team ? "vs" : "at";
    const open = "score" in game ? h("button", { className: "link", onclick: () => ctx.open(game) }, result(game, team)) : "";
    const detail = [g.neutral ? "neutral site" : "", g.conference ? "conference" : "", g.label ?? ""].filter(Boolean).join(", ");
    return [stageName(session, g).replace(/^Week /, "Wk "), open, h("span", {}, `${where} `, name, detail ? h("small", {}, detail) : "")];
  });
  if (!rows.length) return card(null, h("p", { className: "muted" }, "No games."));
  const box = card(null, table([["Week", "Result", "Opponent"], ...rows]));
  box.classList.add("schedule");
  return box;
}

const POSITIONS = ["QB", "RB", "FB", "WR", "TE", "OL", "DL", "EDGE", "LB", "DB", "CB", "S", "K", "P"];

/** A one-line summary of a player's season so far. */
function seasonLine(p: PlayerLine | undefined): string {
  if (!p) return "";
  const parts: string[] = [];
  if (p.attempts) parts.push(`${p.completions}/${p.attempts}, ${p.passYards} pass yds, ${p.passTouchdowns} TD, ${p.interceptions} INT`);
  if (p.carries) parts.push(`${p.carries} car, ${p.rushYards} yds, ${p.rushTouchdowns} TD`);
  if (p.receptions) parts.push(`${p.receptions} rec, ${p.receivingYards} yds, ${p.receivingTouchdowns} TD`);
  if (p.tackles) parts.push(`${p.tackles} tkl${p.sacks ? `, ${p.sacks} sk` : ""}${p.picks ? `, ${p.picks} int` : ""}`);
  if (p.fieldGoalsAttempted) parts.push(`FG ${p.fieldGoalsMade}/${p.fieldGoalsAttempted}`);
  if (p.punts) parts.push(`${p.punts} punts`);
  return parts.join("; ");
}

function rosterView(ctx: Ctx, team: string): HTMLElement {
  const roster = ctx.session.players?.teams[team];
  if (!roster) return card(null, h("p", { className: "muted" }, "This season has no player names for this team."));
  const lines = playerTotals(ctx.session.season.records).get(team) ?? {};
  const byName = new Map<string, { name: string; jersey: number | null; position: string }>();
  for (const [name, jersey, position] of [...roster.pass, ...roster.rush, ...roster.target, ...roster.defend]) {
    if (!byName.has(name)) byName.set(name, { name, jersey, position });
  }
  if (roster.kicker) byName.set(roster.kicker[0], { name: roster.kicker[0], jersey: roster.kicker[1], position: "K" });
  if (roster.punter && !byName.has(roster.punter[0])) byName.set(roster.punter[0], { name: roster.punter[0], jersey: roster.punter[1], position: "P" });
  const rank = (position: string) => {
    const i = POSITIONS.indexOf(position);
    return i < 0 ? POSITIONS.length : i;
  };
  const players = [...byName.values()].sort((a, b) => rank(a.position) - rank(b.position) || a.name.localeCompare(b.name));
  const box = card(
    null,
    table([["#", "Player", "Pos"], ...players.map((p) => [p.jersey ?? "", h("span", {}, shortName(p.name), h("small", {}, seasonLine(lines[p.name]))), p.position])]),
    h("p", { className: "muted" }, "Only players who get playing time in the model are listed."),
  );
  box.classList.add("roster");
  return box;
}

function statsView(ctx: Ctx, team: string): HTMLElement[] {
  const { session } = ctx;
  const { season } = session;
  const totals = teamTotals(season.records);
  const line = totals.get(team);
  if (!line) return [h("p", { className: "muted" }, "Statistics appear once games have been played.")];
  const fbs = [...session.conferenceOf.keys(), ...season.alignment.independents];
  const rank = (c: Category) => rankTeams(totals, c, fbs).findIndex((r) => r.team === team) + 1;
  const out: HTMLElement[] = [
    card(null, table([["", "Per game", "Rank"], ...CATEGORIES.map((c) => [c.label.replace(/ \(.*\)/, ""), c.value(line as Totals).toFixed(c.decimals), rank(c) || ""])])),
  ];
  const lines = playerTotals(season.records).get(team);
  if (lines) {
    for (const c of PLAYER_CATEGORIES.filter((c) => ["passYards", "rushYards", "receivingYards", "tackles", "sacks"].includes(c.id))) {
      const best = leaders(new Map([[team, lines]]), c, undefined, 5);
      if (!best.length) continue;
      out.push(card(c.label, table([["Player", ...c.columns.map(([header]) => header)], ...best.map((p) => [`${shortName(p.name)} (${p.position})`, ...c.columns.map(([, value]) => value(p))])])));
    }
  }
  return out;
}

function pollsView(ctx: Ctx, team: string): HTMLElement {
  const { session } = ctx;
  const { polls, records } = session.season;
  const rows = polls.map((poll, i): Cell[] => {
    const rank = poll.indexOf(team) + 1;
    const before = records.filter((r) => r.round < i);
    const last = records.find((r) => r.round === i - 1 && (r.home === team || r.away === team));
    const other = last ? (last.home === team ? last.away : last.home) : "";
    const was = i > 0 ? polls[i - 1].indexOf(team) + 1 : 0;
    const move = i === 0 || !rank || !was || was === rank ? "" : was > rank ? `▲${was - rank}` : `▼${rank - was}`;
    return [pollName(session, i), rank && rank <= 25 ? rank : "NR", text(record(before, team)), move, last ? `${result(last, team)} ${last.home === team || last.neutral ? "vs" : "at"} ${teamName(session, other)}` : i ? "Bye" : ""];
  });
  const best = Math.min(...polls.map((p) => p.indexOf(team) + 1).filter((n) => n > 0), 999);
  return card(null, table([["Poll", "Rank", "Record", "Move", "Last game"], ...rows]), best <= 25 ? h("p", { className: "muted" }, `Best ranking: ${best}.`) : "");
}

export function teamsTab(ctx: Ctx): HTMLElement {
  const { session, ui } = ctx;
  const { season } = session;
  const fbs = [...session.conferenceOf.keys(), ...season.alignment.independents];
  const team = fbs.includes(ui.teamPage) ? ui.teamPage : fbs[0];
  const t = session.teams.get(team)!;
  const names = fbs.map((id): [string, string] => [id, teamName(session, id)]).sort((a, b) => a[1].localeCompare(b[1]));

  const regular = season.records.filter(isRegular);
  const overall = text(record(regular, team));
  const conferenceId = session.conferenceOf.get(team);
  const conference = season.alignment.conferences.find((c) => c.id === conferenceId);
  let standing = "Independent";
  let inConference = "";
  if (conference) {
    const table_ = conferenceTable(season, session.format, conference);
    const row = table_.find((r) => r.team === team)!;
    inConference = row.conference;
    standing = `${season.played ? place(table_.indexOf(row) + 1) : "—"} in ${conference.name}`;
  }
  const latest = season.polls.at(-1)!.indexOf(team) + 1;
  const rank = session.league === "nfl" ? "" : latest && latest <= 25 ? `#${latest} in the poll` : "Unranked";
  const color = teamColor(t);
  const finalGame = season.records.find((r) => r.stage === (session.league === "nfl" ? "nfl-super-bowl" : "cfp-final") && (r.home === team || r.away === team));
  const note = champion(season) === team ? (session.league === "nfl" ? "Super Bowl champions" : "National champions") : finalGame ? (session.league === "nfl" ? "Lost the Super Bowl" : "Lost the national championship") : "";

  const head = h(
    "section",
    { className: "card teamhead", style: `background:${color};color:${textOn(color)}` },
    logo(t),
    h("div", {}, h("h1", {}, t.name), h("p", {}, `${overall} overall${conference ? `, ${inConference} in conference` : ""} · ${standing}${rank ? ` · ${rank}` : ""}${note ? ` · ${note}` : ""}`)),
  );
  const views = h("div", { className: "sub" }, ...viewsOf(session).map(([id, label]) =>
    h("button", { className: ui.teamView === id ? "active" : "", onclick: () => { ui.teamView = id; ctx.redraw(); } }, label)));
  const body = ui.teamView === "roster" ? [rosterView(ctx, team)] : ui.teamView === "stats" ? statsView(ctx, team) : ui.teamView === "polls" ? [pollsView(ctx, team)] : [scheduleView(ctx, team)];
  return h("div", { className: "teampage" }, select(names, team, (v) => { ui.teamPage = v; ctx.redraw(); }, "Team"), head, views, ...body);
}
