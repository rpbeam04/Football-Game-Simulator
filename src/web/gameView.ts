/** One game: shown all at once, or fed play by play like a live broadcast. */
import { boxScore } from "../engine/boxScore.ts";
import { simulateGame } from "../engine/game.ts";
import type { Config, PlayEvent, Team } from "../engine/types.ts";
import { describePlay, formatClock, periodName, situation } from "../text/describe.ts";
import { scoringPlays, statLines } from "../text/stats.ts";
import { card, h, logo, table, teamColor, textOn } from "./dom.ts";

const PLAY_MILLISECONDS = 1000;

export interface GameSettings {
  neutralSite: boolean;
  seed: string;
  live: boolean;
}

/** Returns a function that stops the live feed. */
export function showGame(root: HTMLElement, teams: [Team, Team], config: Config, settings: GameSettings): () => void {
  const { events } = simulateGame(teams[0], teams[1], config, settings);
  const [home, away] = teams;

  const scorebug = h("div", { className: settings.live ? "scorebug live" : "scorebug" });
  const controls = h("div", { className: "row", style: "margin-bottom:12px" });
  const feed = h("ul", { className: "plays" });
  const stats = h("div");
  let shown = 0;
  let timer: number | undefined;

  const where = settings.neutralSite ? "Neutral field" : `at ${home.name}`;
  const note = h("p", { className: "muted" }, `${where} · seed ${settings.seed}`);

  function playRow(e: PlayEvent, showScore: boolean): HTMLElement {
    if (e.type === "periodEnd") return h("li", { className: "period" }, describePlay(e, teams));
    const when = `${periodName(e.quarter)}${e.quarter > 4 ? "" : ` ${formatClock(e.clock)}`}`;
    const detail = showScore ? `${away.abbr} ${e.score[1]}, ${home.abbr} ${e.score[0]}` : situation(e, teams);
    return h(
      "li",
      { style: `border-left-color:${teamColor(teams[e.offense])}` },
      h("small", {}, [when, detail].filter(Boolean).join(" · ")),
      describePlay(e, teams),
    );
  }

  /** The score, and the situation about to be played. */
  function drawScorebug(): void {
    const last = events[shown - 1];
    const next = events[shown];
    const score = last ? last.score : [0, 0];
    const team = (side: 0 | 1) => {
      const color = teamColor(teams[side]);
      const hasBall = next && next.type !== "periodEnd" && next.offense === side;
      return h(
        "div",
        { className: "team", style: `background:${color};color:${textOn(color)}` },
        logo(teams[side]),
        h("span", { className: "name" }, `${teams[side].name}${hasBall ? " ●" : ""}`),
        h("span", { className: "score" }, String(score[side])),
      );
    };
    let clock = "Final";
    let detail = last && last.quarter > 4 ? periodName(last.quarter) : "";
    if (next) {
      clock = `${periodName(next.quarter)}${next.quarter > 4 ? "" : ` ${formatClock(next.clock)}`}`;
      detail = next.type === "kickoff" ? "Kickoff" : situation(next, teams);
    }
    scorebug.replaceChildren(team(1), team(0), h("div", { className: "status" }, h("span", {}, clock), h("span", {}, detail)));
  }

  function drawStats(): void {
    const box = boxScore(events.slice(0, shown));
    const overtime = box[0].byQuarter.length > 4;
    const line = (side: 0 | 1) => [
      teams[side].abbr,
      ...Array.from({ length: overtime ? 5 : 4 }, (_, i) => box[side].byQuarter[i] ?? 0),
      box[side].points,
    ];
    stats.replaceChildren(
      card("Score by quarter", table([["", "1", "2", "3", "4", ...(overtime ? ["OT"] : []), "T"], line(1), line(0)])),
      card(
        "Team stats",
        table([["", away.abbr, home.abbr], ...statLines().map(([label, pick]) => [label, pick(box[1]), pick(box[0])])]),
      ),
    );
    if (shown === events.length) {
      stats.append(card("Scoring", h("ul", { className: "plays" }, ...scoringPlays(events).map((e) => playRow(e, true)))));
    }
  }

  function draw(): void {
    drawScorebug();
    drawStats();
  }

  function stop(): void {
    window.clearInterval(timer);
    timer = undefined;
  }

  function finish(): void {
    stop();
    while (shown < events.length) feed.prepend(playRow(events[shown++], false));
    controls.remove();
    draw();
  }

  function advance(): void {
    feed.prepend(playRow(events[shown++], false));
    if (shown === events.length) finish();
    else draw();
  }

  if (settings.live) {
    const pause = h("button", {}, "Pause");
    const play = () => (timer = window.setInterval(advance, PLAY_MILLISECONDS));
    pause.onclick = () => {
      if (timer === undefined) play();
      else stop();
      pause.textContent = timer === undefined ? "Resume" : "Pause";
    };
    controls.append(pause, h("button", { onclick: finish }, "Skip to end"));
    root.append(note, scorebug, controls, card("Play by play", feed), stats);
    draw();
    play();
  } else {
    const all = h("details", { className: "card" }, h("summary", {}, "Play by play"), feed);
    root.append(note, scorebug, stats, all);
    while (shown < events.length) feed.append(playRow(events[shown++], false));
    draw();
  }
  return stop;
}
