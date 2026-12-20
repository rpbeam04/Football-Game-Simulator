/** The power ratings page. The numbers are worked out when the site is built. */
import type { PowerRating } from "../engine/powerRatings.ts";
import type { Team } from "../engine/types.ts";
import { card, h, logo } from "./dom.ts";
import { readSetting, saveSetting } from "./storage.ts";

const TALENT_SETTING = "ratings-talent";

export interface RatingsFile {
  games: number;
  /** with roster talent in the team ratings, and from plays alone */
  talent: PowerRating[];
  /** missing for a league without roster talent in its ratings (the NFL) */
  noTalent?: PowerRating[];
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
  const talent = h("input", { type: "checkbox", checked: readSetting(TALENT_SETTING) !== "off" });

  // the rank stays the national one when a conference is picked
  const draw = () =>
    body.replaceChildren(
      ...(talent.checked || !file.noTalent ? file.talent : file.noTalent).flatMap((rating, i) => {
        const team = byId.get(rating.id)!;
        if (picker.value && team.conference !== picker.value) return [];
        const name = h("div", { className: "team" }, logo(team, "#ffffff"), h("span", {}, team.name, h("small", {}, team.conference)));
        return [h("tr", {}, h("td", {}, String(i + 1)), h("td", {}, name), h("td", {}, signed(rating.margin)))];
      }),
    );
  picker.onchange = draw;
  talent.onchange = () => {
    saveSetting(TALENT_SETTING, talent.checked ? "on" : "off");
    draw();
  };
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
      ...(file.noTalent ? [h("label", { className: "toggle" }, "Include roster talent", talent)] : []),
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
