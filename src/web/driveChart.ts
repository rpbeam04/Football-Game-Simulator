/** A drive chart for live games: the current drive's plays as team colored bars on a field, one row per play. */
import { drives, type Drive } from "../engine/drives.ts";
import type { PlayEvent, Team } from "../engine/types.ts";
import { driveDetail, driveResult } from "../text/drives.ts";
import { card, h, teamColor, textOn } from "./dom.ts";

// The field runs from the home team's goal line (0) to the away team's (100), with a 10 yard end zone at each end.
const END_ZONE = 10;
const percent = (yard: number) => `${(((yard + END_ZONE) / (100 + 2 * END_ZONE)) * 100).toFixed(2)}%`;

/** Where a play starts and ends on that field. Plays that gain nothing are a mark, not a bar. */
function span(e: PlayEvent): { from: number; to: number } {
  const direction = e.offense === 0 ? 1 : -1; // the home team drives toward the away end
  const start = e.offense === 0 ? 100 - e.yardsToGoal : e.yardsToGoal;
  const clamp = (yard: number) => Math.max(0, Math.min(100, yard));
  const goal = e.offense === 0 ? 100 : 0;
  if (e.type === "fieldGoal") return { from: start, to: goal };
  if (e.touchdown === e.offense) return { from: start, to: goal };
  if (e.result === "incomplete" || e.result === "interception") return { from: start, to: start };
  return { from: start, to: clamp(start + direction * e.yards) };
}

function label(e: PlayEvent): string {
  const down = e.down ? `${e.down}&${e.distance} ` : "";
  const gain = (yards: number) => (yards > 0 ? `+${yards}` : String(yards));
  const text = (() => {
    if (e.type === "penalty") return `Penalty ${gain(e.yards)}`;
    if (e.type === "punt") return `Punt ${e.yards}`;
    if (e.type === "fieldGoal") return `FG ${e.yardsToGoal + 17} ${e.result === "good" ? "good" : "no good"}`;
    if (e.result === "incomplete") return "Incomplete";
    if (e.result === "interception") return "Interception";
    if (e.touchdown !== null) return `${e.type === "pass" ? "Pass" : "Run"} TD`;
    if (e.type === "sack") return `Sack ${gain(e.yards)}`;
    if (e.type === "kneel") return "Kneel";
    return `${e.type === "pass" ? "Pass" : "Rush"} ${gain(e.yards)}${e.result === "fumble" ? " fumble" : ""}`;
  })();
  return down + text;
}

/** The drive in progress, or the last one with a snap; nothing before the first. */
function currentDrive(events: PlayEvent[]): Drive | undefined {
  return drives(events).filter((d) => d.snaps.length).at(-1);
}

/**
 * `events` are the plays shown so far and `next` the one about to be played. A drive is over once the ball changes hands,
 * a try follows, or the game ends.
 */
export function driveChart(events: PlayEvent[], next: PlayEvent | undefined, teams: [Team, Team]): HTMLElement | null {
  const drive = currentDrive(events);
  if (!drive) return null;
  const [home, away] = teams;
  // two teams in the same color would be unreadable on one field
  const colors: [string, string] = [teamColor(home), teamColor(away) === teamColor(home) ? "#8a8a8a" : teamColor(away)];
  const over = !next || next.type === "kickoff" || next.type === "extraPoint" || next.type === "twoPoint" || next.offense !== drive.offense;

  const lines = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map((yard) => h("div", { className: yard % 50 === 0 ? "yard goal" : "yard", style: `left:${percent(yard)}` }));
  const numbers = [10, 20, 30, 40, 50, 60, 70, 80, 90].map((yard) => h("span", { style: `left:${percent(yard)}` }, String(yard <= 50 ? yard : 100 - yard)));
  const endZone = (side: 0 | 1) => h("div", { className: "endzone", style: `background:${colors[side]};color:${textOn(colors[side])};${side === 0 ? "left:0" : "right:0"};width:${percent(0)}` }, h("span", {}, teams[side].abbr));
  const rows = drive.snaps.map((e) => {
    const { from, to } = span(e);
    const [left, right] = [Math.min(from, to), Math.max(from, to)];
    const kind = e.type === "penalty" ? "penalty" : e.type === "punt" || e.type === "fieldGoal" ? "kick" : "";
    const turnover = e.result === "interception" || e.result === "fumble";
    const bar = h("div", { className: `bar ${kind}${right === left ? " mark" : ""}${turnover ? " turnover" : ""}`, style: `left:${percent(left)};width:calc(${percent(right)} - ${percent(left)});--team:${colors[e.offense]}` });
    // the text goes on whichever side of the bar has more room
    const words = h("span", { className: "words", style: 100 - right > left ? `left:calc(${percent(right)} + 0.25rem)` : `right:calc(100% - ${percent(left)} + 0.25rem)` }, label(e));
    return h("div", { className: "playrow" }, bar, words);
  });

  return card(
    `Drive chart · ${teams[drive.offense].name}`,
    h("p", { className: "muted drivecaption" }, `${driveDetail(drive)} · ${over ? driveResult(drive) : "in progress"}`),
    h("div", { className: "drivechart" },
      h("div", { className: "yardnumbers" }, ...numbers),
      h("div", { className: "field" }, ...lines, endZone(0), endZone(1), ...rows)),
  );
}
