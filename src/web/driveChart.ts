/**
 * A drive chart for live games: the latest plays as bars on a field, newest at the top, with no text.
 * Offensive plays are in the team's color; kicks, kick returns and turnovers are in its alternate color.
 */
import type { PlayEvent, Team } from "../engine/types.ts";
import { h, logo, teamColor, textOn } from "./dom.ts";

/** How many plays the chart keeps. */
export const CHART_PLAYS = 8;

// The field runs from the home team's goal line (0) to the away team's (100), with a 10 yard end zone at each end.
const END_ZONE = 10;
const percent = (yard: number) => `${(((yard + END_ZONE) / (100 + 2 * END_ZONE)) * 100).toFixed(2)}%`;

const KICKOFF_SPOT = 35; // kickoffs are from the kicking team's 35

/** Where a play starts and ends on that field. Plays that gain nothing are a mark, not a bar. */
function span(e: PlayEvent): { from: number; to: number } {
  const direction = e.offense === 0 ? 1 : -1; // the home team drives toward the away end
  const at = (yardsToGoal: number) => (e.offense === 0 ? 100 - yardsToGoal : yardsToGoal);
  const goal = e.offense === 0 ? 100 : 0;
  const clamp = (yard: number) => Math.max(0, Math.min(100, yard));
  if (e.type === "kickoff") return { from: at(KICKOFF_SPOT), to: e.touchdown === e.offense ? goal : at(100 - e.yards) };
  const start = at(e.yardsToGoal);
  if (e.type === "fieldGoal" || e.touchdown === e.offense) return { from: start, to: goal };
  if (e.result === "incomplete" || e.result === "interception") return { from: start, to: start };
  return { from: start, to: clamp(start + direction * e.yards) };
}

/** A tint of a hex color toward white. */
function lighten(color: string, share: number): string {
  const channels = [1, 3, 5].map((i) => Math.round(parseInt(color.slice(i, i + 2), 16) + (255 - parseInt(color.slice(i, i + 2), 16)) * share));
  return `#${channels.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

/** The alternate color, or a tint of the main one when the alternate is white or too close to it to show on the field. */
function alternate(team: Team, main: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(team.altColor.slice(i, i + 2), 16) || 0);
  const [mr, mg, mb] = [1, 3, 5].map((i) => parseInt(main.slice(i, i + 2), 16) || 0);
  const light = 0.299 * r + 0.587 * g + 0.114 * b > 215;
  const near = Math.abs(r - mr) + Math.abs(g - mg) + Math.abs(b - mb) < 120;
  return light || near || !/^#[0-9a-f]{6}$/i.test(team.altColor) ? lighten(main, 0.55) : team.altColor;
}

/** Kicks, returns and plays that end with the other team having the ball. */
function special(e: PlayEvent): boolean {
  return e.type === "kickoff" || e.type === "punt" || e.type === "fieldGoal" || e.result === "interception" || e.result === "fumble" || e.turnoverOnDowns;
}

/** The plays the chart draws: the latest few snaps and kickoffs, oldest first. */
export const chartPlays = (events: PlayEvent[]): PlayEvent[] =>
  events.filter((e) => e.type !== "periodEnd" && e.type !== "extraPoint" && e.type !== "twoPoint").slice(-CHART_PLAYS);

export function driveChart(events: PlayEvent[], teams: [Team, Team]): HTMLElement {
  const [home, away] = teams;
  const main: [string, string] = [teamColor(home), teamColor(away) === teamColor(home) ? "#8a8a8a" : teamColor(away)];
  const alt: [string, string] = [alternate(home, main[0]), alternate(away, main[1])];

  const lines = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map((yard) => h("div", { className: yard % 50 === 0 ? "yard goal" : "yard", style: `left:${percent(yard)}` }));
  const endZone = (side: 0 | 1) => h("div", { className: "endzone", style: `background:${main[side]};color:${textOn(main[side])};${side === 0 ? "left:0" : "right:0"};width:${percent(0)}` }, logo(teams[side], main[side]));
  // newest first; the chart keeps its height before the game has produced enough plays
  const plays = chartPlays(events).reverse();
  const rows = Array.from({ length: CHART_PLAYS }, (_, i) => {
    const e = plays[i];
    if (!e) return h("div", { className: "playrow" });
    const { from, to } = span(e);
    const [left, right] = [Math.min(from, to), Math.max(from, to)];
    const color = special(e) ? alt[e.offense] : main[e.offense];
    const kind = e.type === "penalty" ? "penalty" : "";
    return h("div", { className: "playrow" }, h("div", { className: `bar ${kind}${right === left ? " mark" : ""}`, style: `left:${percent(left)};width:calc(${percent(right)} - ${percent(left)});--team:${color}` }));
  });
  return h("div", { className: "drivechart" }, h("div", { className: "field" }, ...lines, endZone(0), endZone(1), ...rows));
}
