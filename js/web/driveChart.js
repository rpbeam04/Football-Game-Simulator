import { h, logo, teamColor, textOn } from "./dom.js";
import { downLines, following, span } from "./driveSpans.js";
/** How many plays the chart keeps. */
export const CHART_PLAYS = 8;
// The field runs from the home team's goal line (0) to the away team's (100), with a 10 yard end zone at each end.
const END_ZONE = 10;
const percent = (yard) => `${(((yard + END_ZONE) / (100 + 2 * END_ZONE)) * 100).toFixed(2)}%`;
/** A tint of a hex color toward white. */
function lighten(color, share) {
    const channels = [1, 3, 5].map((i) => Math.round(parseInt(color.slice(i, i + 2), 16) + (255 - parseInt(color.slice(i, i + 2), 16)) * share));
    return `#${channels.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}
const kick = (e) => e.type === "kickoff" || e.type === "punt" || e.type === "fieldGoal";
const turnover = (e) => e.result === "interception" || e.result === "fumble" || e.turnoverOnDowns;
/** The latest rows among the first `shown` events, oldest first. Every kickoff after the opening one is preceded by the score, and the end of the game by the final score. */
export function chartRows(events, shown) {
    const rows = [];
    events.slice(0, shown).forEach((e, index) => {
        if (e.type === "periodEnd" || e.type === "extraPoint" || e.type === "twoPoint")
            return;
        if (e.type === "kickoff" && index > 0)
            rows.push({ index, score: true });
        rows.push({ index });
    });
    if (shown === events.length && shown > 0)
        rows.push({ index: shown - 1, score: true, final: true });
    return rows.slice(-CHART_PLAYS);
}
/** `events` is the whole game and `shown` how many of its plays have been played; the next play tells where the last one ended. */
export function driveChart(events, shown, teams, neutralSite = false) {
    const [home, away] = teams;
    const main = [teamColor(home), teamColor(away) === teamColor(home) ? "#8a8a8a" : teamColor(away)];
    const alt = [home.altColor, away.altColor]; // as on file from CFBD
    const tint = [lighten(main[0], 0.55), lighten(main[1], 0.55)]; // kicks
    const lines = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map((yard) => h("div", { className: yard % 50 === 0 ? "yard goal" : "yard", style: `left:${percent(yard)}` }));
    const endZone = (side) => h("div", { className: "endzone", style: `background:${main[side]};color:${textOn(main[side])};${side === 0 ? "left:0" : "right:0"};width:${percent(0)}` }, logo(teams[side], main[side]));
    // where the next snap will be, and how far it must go
    const down = downLines(shown < events.length ? following(events, shown - 1) : undefined);
    const downMarks = down ? [h("div", { className: "scrimmage", style: `left:${percent(down.scrimmage)}` }), h("div", { className: "togain", style: `left:${percent(down.toGain)}` })] : [];
    // the home team's logo, faded, at midfield; a neutral field has none
    const midfield = neutralSite ? [] : [h("div", { className: "midlogo" }, logo(home, "#e3efe0"))];
    // newest first; the chart keeps its height before the game has produced enough plays
    const plays = chartRows(events, shown).reverse();
    const rows = Array.from({ length: CHART_PLAYS }, (_, i) => {
        const row = plays[i];
        if (row === undefined)
            return h("div", { className: "playrow" });
        const e = events[row.index];
        if (row.score) {
            // the score after the try, centered at midfield; the home team is on the left like its end zone
            return h("div", { className: `playrow scorerow${i === 0 ? " newest" : ""}` }, h("span", {}, `${home.abbr} ${e.score[0]} - ${away.abbr} ${e.score[1]}${row.final ? " · FINAL" : ""}`));
        }
        const { from, to } = span(e, following(events, row.index));
        const [left, right] = [Math.min(from, to), Math.max(from, to)];
        const color = kick(e) ? tint[e.offense] : turnover(e) ? alt[e.offense] : main[e.offense];
        const kind = e.type === "penalty" ? "penalty" : "";
        return h("div", { className: "playrow" }, h("div", { className: `bar ${kind}${right === left ? " mark" : ""}`, style: `left:${percent(left)};width:calc(${percent(right)} - ${percent(left)});--team:${color}` }));
    });
    return h("div", { className: "drivechart" }, h("div", { className: "field" }, ...lines, ...midfield, ...downMarks, endZone(0), endZone(1), ...rows));
}
