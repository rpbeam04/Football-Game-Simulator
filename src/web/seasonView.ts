/** The season page (beta): choose one season or many, then play them. */
import { POSTSEASONS, type PostseasonKey } from "../season/postseason.ts";
import { card, h } from "./dom.ts";
import { showManySeasons } from "./manySeasons.ts";
import type { SeasonSetup } from "./seasonSession.ts";
import { showSingleSeason } from "./singleSeason.ts";

export type { SeasonSetup };

const MAX_SEASONS = 1000;
const choices = { many: false, weekly: false, count: 100, seed: "", postseason: "cfp12" as PostseasonKey };

/** Returns a function that stops whatever is running. */
export function showSeason(root: HTMLElement, setup: SeasonSetup): () => void {
  let stop = () => {};

  function start(): void {
    const seed = choices.seed || String(Math.floor(Math.random() * 1e9));
    root.replaceChildren();
    stop = choices.many
      ? showManySeasons(root, setup, { seed, count: choices.count, postseason: choices.postseason }, menu)
      : showSingleSeason(root, setup, { seed, weekly: choices.weekly, postseason: choices.postseason }, menu);
  }

  function menu(): void {
    stop();
    stop = () => {};
    root.replaceChildren();
    const toggle = (labels: [string, string], value: boolean, change: (on: boolean) => void) => {
      const buttons = labels.map((label, i) => h("button", { onclick: () => pick(i === 1) }, label));
      const pick = (on: boolean) => {
        change(on);
        buttons.forEach((b, i) => b.classList.toggle("active", (i === 1) === on));
      };
      pick(value);
      return h("div", { className: "row modes", style: "margin-bottom:10px" }, ...buttons);
    };

    const count = h("input", { type: "number", min: "2", max: String(MAX_SEASONS), value: String(choices.count), inputMode: "numeric" });
    count.onchange = () => {
      choices.count = Math.min(Math.max(Math.round(Number(count.value)) || 100, 2), MAX_SEASONS);
      count.value = String(choices.count);
    };
    const countRow = h("label", {}, h("span", { className: "muted" }, `Number of seasons (up to ${MAX_SEASONS.toLocaleString()})`), count);
    const pace = toggle(["Simulate to the end", "Week by week"], choices.weekly, (on) => (choices.weekly = on));
    const paceRow = h("div", {}, h("p", { className: "muted" }, "How to play it"), pace);
    const kind = toggle(["One season", "Many seasons"], choices.many, (on) => {
      choices.many = on;
      countRow.hidden = !on;
      paceRow.hidden = on;
    });
    countRow.hidden = !choices.many;
    paceRow.hidden = choices.many;

    const seed = h("input", { type: "text", value: choices.seed, placeholder: "Random" });
    seed.oninput = () => (choices.seed = seed.value.trim());

    const format = h("select", {}, ...POSTSEASONS.map(([key, name]) => h("option", { value: key }, name)));
    format.value = choices.postseason;
    format.onchange = () => (choices.postseason = format.value as PostseasonKey);
    const postseasonRow = h("label", {}, h("span", { className: "muted" }, "Postseason format"), format);
    postseasonRow.hidden = setup.league === "nfl"; // the NFL plays its own playoff

    const { years, changeYear } = setup;
    const year = h("select", {}, ...(years ?? [setup.data.season]).map((y) => h("option", { value: String(y) }, String(y))));
    year.value = String(setup.data.season);
    year.onchange = () => changeYear?.(Number(year.value));
    const yearRow = h("label", {}, h("span", { className: "muted" }, "Season (real schedule and teams of that year)"), year);
    yearRow.hidden = !changeYear || (years?.length ?? 0) < 2;
    const older = setup.data.season < 2024;

    root.append(
      h("h1", {}, `${setup.data.season} season (beta)`),
      h(
        "p",
        { className: "muted" },
        setup.league === "nfl"
          ? "Beta. Plays the real schedule with simulated results, then that year's playoff and the Super Bowl. " +
              "Standings use the NFL tiebreakers, and each season has the overtime rules of its time."
          : "Beta. Plays the real schedule with simulated results, then conference championships and the 12-team playoff. " +
              "The rankings imitate the AP poll, standings use simple tiebreakers, and bowls outside the playoff are not played yet." +
              (older ? " For this older season the playoff format you choose is applied to that year's teams." : "") +
              (setup.data.season < 2015 ? " Ratings come from plays alone (no roster talent)." : ""),
      ),
      card(null, yearRow, postseasonRow, kind, paceRow, countRow, h("details", {}, h("summary", { className: "muted" }, "Replay a seed"), seed)),
      h("button", { className: "primary", onclick: start }, "Simulate"),
    );
  }

  menu();
  return () => stop();
}
