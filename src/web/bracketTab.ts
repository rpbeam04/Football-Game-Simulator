/** The playoff as a bracket: each game sits beside the games that feed it, lines join them, and the champion is at the end. */
import { bracketLayout } from "../season/bracketLayout.ts";
import { nflField } from "../season/nflPostseason.ts";
import { fieldOf, projectedChampions, slotTeam, type Match, type Slot } from "../season/postseason.ts";
import type { GameRecord } from "../season/types.ts";
import { champion } from "../season/summary.ts";
import { h, logo, teamColor, textOn } from "./dom.ts";
import { gameBox } from "./gameBox.ts";
import type { Ctx } from "./seasonUi.ts";

// sizes in rem, so the device's text setting scales the whole bracket
const COLLEGE_ROW = 7.5; // height of one row of games; the NFL's boxes carry a kickoff line, so its rows are taller
const COLLEGE_WIDTH = 17; // width of a game; the NFL's longer names get more room
const GAP = 2.5; // between rounds, where the lines run
const TOP = 2; // room for the round names

export function bracketTab(ctx: Ctx): HTMLElement {
  const { session } = ctx;
  const { season, format } = session;
  const spec = format.playoff;
  const nfl = spec.key === "nfl";
  const firstPlayoff = session.stages.findIndex((s) => s.id.startsWith(nfl ? "nfl-" : "cfp-"));
  const set = spec.championships ? season.records.some((r) => r.stage === "championships") : season.played >= firstPlayoff;
  const field = nfl ? nflField(season, format, spec) : fieldOf(season, spec, set ? undefined : projectedChampions(season, format));
  // the NFL numbers seeds within each conference (the field lists the AFC, then the NFC)
  const seeds = new Map(field.seeds.map((t, i) => [t, nfl ? (i % (spec.size / 2)) + 1 : i + 1]));
  const records = new Map(season.records.map((r) => [r.id, r]));
  const rankOf = new Map(season.polls.at(-1)!.slice(0, 25).map((t, i) => [t, i + 1])); // bowl teams show their poll ranking
  const matches = new Map(spec.matches.map((m) => [m.id, m]));
  const team = (id: string) => session.teams.get(id)!;

  // Who is on a side: a seed of the field, or the winner of an earlier game once it has been played.
  const who = (slot: Slot): string | undefined => slotTeam(slot, field.seeds, (id) => records.get(id)?.winner);
  const sideText = (slot: Slot): string => {
    const id = who(slot);
    if (id) return `${seeds.get(id) ?? ""} ${team(id).name}`;
    return "winner" in slot ? `Winner of ${matches.get(slot.winner)!.tag}` : "among" in slot ? "To be decided" : "";
  };

  function box(m: Match): HTMLElement {
    const record = records.get(m.id) as GameRecord | undefined;
    if (record) return gameBox(record, { home: team(record.home), away: team(record.away), seeds, open: () => ctx.open(record) });
    const [a, b] = [who(m.a), who(m.b)];
    if (a && b) {
      const [home, away] = field.seeds.indexOf(a) < field.seeds.indexOf(b) ? [a, b] : [b, a];
      // once the round is the next to play, its games have their kickoff windows
      const round = session.stages.findIndex((st) => st.id === m.stage);
      const scheduled = round >= 0 && round <= season.played ? session.stages[round].games(season, format).find((g) => g.id === m.id) : undefined;
      return gameBox({ id: m.id, stage: "", home, away, neutral: m.neutral, conference: false, label: m.label, broadcast: scheduled?.broadcast }, { home: team(home), away: team(away), seeds });
    }
    return h("div", { className: "waiting" }, h("div", {}, sideText(m.a)), h("div", {}, sideText(m.b)), h("small", {}, m.label));
  }

  const layout = bracketLayout(spec);
  const WIDTH = nfl ? 21 : COLLEGE_WIDTH;
  const ROW = nfl ? 10 : COLLEGE_ROW;
  const { row, column } = layout;
  const next = layout.rows;
  const last = spec.matches.at(-1)!;
  const columns = spec.rounds.length + 1; // the last is the champion
  const left = (col: number) => col * (WIDTH + GAP);
  const top = (y: number) => TOP + y * ROW;
  const totalWidth = left(columns - 1) + WIDTH;
  // across, the bracket takes the width it is given (never less than its natural size, then it scrolls); down, rem
  const across = (rem: number) => `${((rem / totalWidth) * 100).toFixed(3)}%`;
  const totalHeight = TOP + next * ROW;

  const nodes: HTMLElement[] = spec.rounds.map((round, i) => h("div", { className: "roundname", style: `left:${across(left(i))};width:${across(WIDTH)}` }, round.name));
  nodes.push(h("div", { className: "roundname", style: `left:${across(left(columns - 1))};width:${across(WIDTH)}` }, "Champion"));
  const place_ = (el: HTMLElement, col: number, y: number) => {
    const node = h("div", { className: "bnode", style: `left:${across(left(col))};top:${top(y)}rem;width:${across(WIDTH)};height:${ROW}rem` }, el);
    nodes.push(node);
  };
  for (const m of spec.matches) place_(box(m), column(m), row.get(m.id)!);
  const winner = champion(season);
  place_(
    winner
      ? h("div", { className: "champion", style: `background:${teamColor(team(winner))};color:${textOn(teamColor(team(winner)))}` }, logo(team(winner)), h("strong", {}, team(winner).name))
      : h("div", { className: "waiting" }, "Champion"),
    columns - 1,
    row.get(last.id)!,
  );

  // The lines: out of the right side of a game, across the gap and into the left side of the game it feeds.
  const NS = "http://www.w3.org/2000/svg";
  const lines = document.createElementNS(NS, "svg");
  lines.setAttribute("viewBox", `0 0 ${totalWidth} ${totalHeight}`);
  lines.setAttribute("preserveAspectRatio", "none");
  const join = (fromCol: number, fromRow: number, toCol: number, toRow: number) => {
    const [x1, x2] = [left(fromCol) + WIDTH, left(toCol)];
    const [y1, y2] = [top(fromRow) + ROW / 2, top(toRow) + ROW / 2];
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", `M${x1} ${y1}H${(x1 + x2) / 2}V${y2}H${x2}`);
    lines.append(path);
  };
  // (a slot that picks among three or more games, the NFL's reseeded divisional round, has no single line to draw)
  for (const m of spec.matches) {
    for (const slot of [m.a, m.b]) {
      if ("seed" in slot || ("among" in slot && slot.among.length > 2)) continue;
      for (const f of "winner" in slot ? [matches.get(slot.winner)!] : slot.among.map((id) => matches.get(id)!)) join(column(f), row.get(f.id)!, column(m), row.get(m.id)!);
    }
  }
  join(column(last), row.get(last.id)!, columns - 1, row.get(last.id)!);

  // The bowl week of the smaller formats, listed under the bracket once the field is set.
  const bowlStage = spec.bowls && session.stages.find((s) => s.id === "bowls");
  const bowlGames = bowlStage && set ? bowlStage.games(season, format) : [];
  const bowls = bowlStage && h("section", { className: "card" },
    h("h2", {}, bowlStage.name),
    h("p", { className: "muted" }, `The other New Year's Six bowls (${spec.bowls!.rules === "bcs" ? "BCS tie-ins: Rose Big Ten v Pac-10/12, Sugar SEC, Orange ACC/Big East, Fiesta Big 12, each with at-large teams" : "tie-ins: Rose Big Ten v Pac-12, Sugar SEC v Big 12, Orange ACC v Big Ten/SEC/Notre Dame, the rest at-large"}). The best Group of 5 champion is guaranteed a spot.`),
    bowlGames.length
      ? h("div", { className: "bowlgrid" }, ...bowlGames.map((g) => {
          const record = records.get(g.id);
          return record
            ? gameBox(record, { home: team(record.home), away: team(record.away), ranks: rankOf, open: () => ctx.open(record) })
            : gameBox(g, { home: team(g.home), away: team(g.away), ranks: rankOf });
        }))
      : h("p", { className: "muted" }, "The matchups are set after the conference championships."));

  return h(
    "div",
    {},
    h("p", { className: "muted" }, `${spec.description} ${set ? "" : spec.championships
      ? "Shown is the projected field if the season ended now, with each conference's current leader as its champion; it is set after the conference championships."
      : "Shown is the projected field if the season ended now; it is set after the regular season."}`),
    h("section", { className: "card" }, h("div", { className: "scroll" },
      h("div", { className: "bracket", style: `--natural:${totalWidth}rem;--tight:${totalWidth * 0.8}rem;height:${totalHeight}rem` }, lines, ...nodes))),
    ...(bowls ? [bowls] : []),
  );
}
