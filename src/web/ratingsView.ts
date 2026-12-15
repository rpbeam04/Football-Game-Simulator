/** The power ratings page. The numbers are worked out when the site is built. */
import type { PowerRating } from "../engine/powerRatings.ts";
import type { Team } from "../engine/types.ts";
import { card, h, logo } from "./dom.ts";

export interface RatingsFile {
  games: number;
  ratings: PowerRating[];
}

const signed = (margin: number) => (margin > 0.05 ? "+" : "") + (Math.abs(margin) < 0.05 ? 0 : margin).toFixed(1);

export function showRatings(view: HTMLElement, teams: Team[], file: RatingsFile): void {
  const byId = new Map(teams.map((t) => [t.id, t]));
  const conferences = [...new Set(teams.map((t) => t.conference))].sort();
  const picker = h(
    "select",
    { ariaLabel: "Conference" },
    h("option", { value: "" }, "All conferences"),
    ...conferences.map((c) => h("option", { value: c }, c)),
  );
  const body = h("tbody");

  // the rank stays the national one when a conference is picked
  const draw = () =>
    body.replaceChildren(
      ...file.ratings.flatMap((rating, i) => {
        const team = byId.get(rating.id)!;
        if (picker.value && team.conference !== picker.value) return [];
        const name = h("div", { className: "team" }, logo(team), h("span", {}, team.name, h("small", {}, team.conference)));
        return [h("tr", {}, h("td", {}, String(i + 1)), h("td", {}, name), h("td", {}, signed(rating.margin)))];
      }),
    );
  picker.onchange = draw;
  draw();

  view.append(
    h("h1", {}, "Power ratings"),
    h(
      "p",
      { className: "muted" },
      `Expected margin in points against an average team on a neutral field, from ${file.games.toLocaleString()} ` +
        "simulated games per team. Ratings come from play-by-play, not wins and losses.",
    ),
    card(
      null,
      picker,
      h(
        "table",
        { className: "ratings" },
        h("thead", {}, h("tr", {}, h("th", {}, "Rank"), h("th", {}, "Team"), h("th", {}, "Margin"))),
        body,
      ),
    ),
  );
}
