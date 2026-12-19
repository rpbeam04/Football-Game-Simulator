/** The 12-team playoff bracket: the field is projected until the conference championships are played. */
import { FIRST_ROUND, firstId, playoffField, projectedChampions, QUARTERFINALS, quarterId, SEMIFINALS, semiId } from "../season/postseason.ts";
import type { GameRecord } from "../season/types.ts";
import { card, h } from "./dom.ts";
import { gameBox } from "./gameBox.ts";
import type { Ctx } from "./seasonUi.ts";

export function bracketTab(ctx: Ctx): HTMLElement {
  const { session } = ctx;
  const { season, format } = session;
  const set = season.records.some((r) => r.stage === "championships");
  const field = playoffField(season, 12, 5, set ? undefined : projectedChampions(season, format));
  const seeds = new Map(field.seeds.map((t, i) => [t, i + 1]));
  const byId = new Map(season.records.map((r) => [r.id, r]));
  const team = (id: string) => session.teams.get(id)!;
  const seed = (n: number) => field.seeds[n - 1];

  /** A game that may not have been played: its record, or a placeholder naming who is waiting. */
  function slot(id: string, home: string | undefined, away: string | undefined, hint: string, label: string): HTMLElement {
    const record = byId.get(id) as GameRecord | undefined;
    if (record) return gameBox(record, { home: team(record.home), away: team(record.away), seeds, open: () => ctx.open(record), openTeam: ctx.openTeam });
    if (home && away) {
      return gameBox({ id, stage: "", home, away, neutral: true, conference: false, label }, { home: team(home), away: team(away), seeds, openTeam: ctx.openTeam });
    }
    return h("div", { className: "waiting" }, `${hint}${home ? ` vs ${team(home).name}` : ""}`);
  }
  const winner = (id: string) => byId.get(id)?.winner;
  const order = (a: string, b: string) => (seeds.get(a)! < seeds.get(b)! ? [a, b] : [b, a]);

  const first = FIRST_ROUND.map(([high, low]) => {
    const [a, b] = order(seed(high), seed(low));
    return slot(firstId(high, low), a, b, "", "First round");
  });
  const quarters = QUARTERFINALS.map(([top, opponent]) => {
    const [high, low] = opponent.split("v").map(Number);
    const other = winner(firstId(high, low));
    return slot(quarterId(top), seed(top), other, `Seed ${top}, waiting on the ${high}/${low} winner`, "Quarterfinal");
  });
  const semis = SEMIFINALS.map(([a, b], i) => {
    const [x, y] = [winner(quarterId(a)), winner(quarterId(b))];
    return slot(semiId(i + 1), x, y, "Waiting on the quarterfinals", "Semifinal");
  });
  const finalists = [winner(semiId(1)), winner(semiId(2))];
  const final = slot("cfp-final", finalists[0], finalists[1], "Waiting on the semifinals", "National championship");

  const round = (title: string, items: HTMLElement[]) => h("div", { className: "round" }, h("h3", {}, title), ...items);
  return h(
    "div",
    {},
    h("p", { className: "muted" }, set
      ? "The field: the five highest-ranked conference champions and the seven highest-ranked other teams, seeded by the poll."
      : "Projected field if the season ended now, with each conference's current leader as its champion. The field is set after the conference championships."),
    card(null, h("div", { className: "bracket" }, round("First round", first), round("Quarterfinals", quarters), round("Semifinals", semis), round("Championship", [final]))),
  );
}
