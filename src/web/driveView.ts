/** The finished game's play by play: one dropdown per drive. */
import { drives } from "../engine/drives.ts";
import type { PlayEvent, Team } from "../engine/types.ts";
import { driveDetail, driveResult, isScoring } from "../text/drives.ts";
import { h, teamColor } from "./dom.ts";

/** `playRow` draws one play inside its drive. */
export function driveView(events: PlayEvent[], teams: [Team, Team], playRow: (e: PlayEvent) => HTMLElement): HTMLElement {
  const [home, away] = teams;
  let score: [number, number] = [0, 0];
  const rows = drives(events).map((drive) => {
    const scoring = isScoring(drive, score);
    score = drive.events[drive.events.length - 1].score;
    const element = h(
      "details",
      { className: scoring ? "drive scoring" : "drive", style: `border-left-color:${teamColor(teams[drive.offense])}` },
      h(
        "summary",
        {},
        h("span", { className: "result" }, `${teams[drive.offense].abbr} · ${driveResult(drive)}`),
        h("span", { className: "tally" }, `${away.abbr} ${score[1]}, ${home.abbr} ${score[0]}`),
        h("small", {}, driveDetail(drive)),
      ),
      h("ul", { className: "plays" }, ...drive.events.map(playRow)),
    );
    return { element, scoring };
  });

  const toggle = (label: string, apply: (on: boolean) => void) => {
    const box = h("input", { type: "checkbox" });
    box.onchange = () => apply(box.checked);
    return h("label", { className: "toggle" }, label, box);
  };
  return h(
    "div",
    {},
    toggle("Scoring drives only", (on) => rows.forEach((row) => (row.element.hidden = on && !row.scoring))),
    toggle("Expand all drives", (on) => rows.forEach((row) => (row.element.open = on))),
    ...rows.map((row) => row.element),
  );
}
