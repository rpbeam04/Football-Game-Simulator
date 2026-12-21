/** The finished game's play by play: one dropdown per drive. */
import { drives } from "../engine/drives.js";
import { driveDetail, driveResult, isScoring } from "../text/drives.js";
import { h, teamColor } from "./dom.js";
/** `playRow` draws one play inside its drive. */
export function driveView(events, teams, playRow) {
    const [home, away] = teams;
    let score = [0, 0];
    const rows = drives(events).map((drive) => {
        const scoring = isScoring(drive, score);
        score = drive.events[drive.events.length - 1].score;
        const element = h("details", { className: scoring ? "drive scoring" : "drive", style: `border-left-color:${teamColor(teams[drive.offense])}` }, h("summary", {}, h("span", { className: "result" }, `${teams[drive.offense].abbr} · ${driveResult(drive)}`), h("span", { className: "tally" }, `${away.abbr} ${score[1]}, ${home.abbr} ${score[0]}`), h("small", {}, driveDetail(drive))), h("ul", { className: "plays" }, ...drive.events.map(playRow)));
        return { element, scoring };
    });
    const toggle = (label, apply) => {
        const box = h("input", { type: "checkbox" });
        box.onchange = () => apply(box.checked);
        return h("label", { className: "toggle" }, label, box);
    };
    return h("div", {}, toggle("Scoring drives only", (on) => rows.forEach((row) => (row.element.hidden = on && !row.scoring))), toggle("Expand all drives", (on) => rows.forEach((row) => (row.element.open = on))), ...rows.map((row) => row.element));
}
