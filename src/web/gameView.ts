/** One game: shown all at once, or fed play by play like a live broadcast. */
import type { Broadcast } from "../season/types.ts";
import { boxScore } from "../engine/boxScore.ts";
import { simulateGame } from "../engine/game.ts";
import type { Config, PlayEvent, Team } from "../engine/types.ts";
import { attributePlays, starterMayMiss } from "../players/attribute.ts";
import { playerBox } from "../players/box.ts";
import type { TeamPlayers } from "../players/types.ts";
import { describePlay, formatClock, periodName, situation } from "../text/describe.ts";
import { deservesPause } from "../text/pacing.ts";
import { playerTables } from "../text/playerStats.ts";
import { scoringPlays, statLines } from "../text/stats.ts";
import { card, h, logo, table, teamColor, textOn } from "./dom.ts";
import { driveChart } from "./driveChart.ts";
import { driveView } from "./driveView.ts";
import { liveControls } from "./liveControls.ts";
import { gameCard } from "./share/cards.ts";
import { shareButton } from "./share/shareButton.ts";

const EXTRA_PAUSE_MILLISECONDS = 1000;

export interface GameSettings {
  neutralSite: boolean;
  seed: string;
  live: boolean;
  /** poll places to show before the names, [home, away] */
  ranks?: [number | undefined, number | undefined];
  /** names for the players of [home, away]; plays are described with real names when given */
  players?: [TeamPlayers | undefined, TeamPlayers | undefined];
  /** who plays quarterback for [home, away], when the season decided it (NFL) */
  passers?: [string | undefined, string | undefined];
  /** the season stage of the game, when it is part of a season (title games keep their starting quarterbacks) */
  stage?: string;
  /** a name for the game, such as a bowl, shown on the shared picture */
  label?: string;
  /** when and where the game is shown, put at the bottom right of the scorebug */
  broadcast?: Broadcast;
  /** when given, a click on a team in the scorebug goes to that team's page */
  openTeam?: (team: string) => void;
}

/** Three marks, one for each timeout, filled while the team still has it. */
function timeoutPips(left: number): HTMLElement {
  return h("span", { className: "timeouts", title: `${left} timeout${left === 1 ? "" : "s"} left` }, ...[0, 1, 2].map((i) => h("span", { className: i < left ? "to" : "to used" })));
}

/** Returns a function that stops the live feed. */
export function showGame(root: HTMLElement, teams: [Team, Team], config: Config, settings: GameSettings): () => void {
  const { events } = simulateGame(teams[0], teams[1], config, settings);
  root.classList.add("gameview", "wide-page"); // wider than the menus on large screens
  const [home, away] = teams;
  const actors = settings.players ? attributePlays(events, settings.players, settings.seed, starterMayMiss(settings.stage), settings.passers) : undefined;
  const describe = (e: PlayEvent) => describePlay(e, teams, actors?.[events.indexOf(e)]);

  const scorebug = h("div", { className: settings.live ? "scorebug live" : "scorebug" });
  const feed = h("ul", { className: "plays" });
  const stats = h("div", { className: "statsbox" });
  const chart = h("div", { className: "chartslot" }); // the drive chart, live games only
  const shareSlot = h("div"); // the share button, at the bottom of the page once the game is over
  let shown = 0;
  const playersOpen = [false, false];
  let timer: number | undefined;
  let controls: HTMLElement | undefined;
  let summary = false; // the live view is over and the page reads as the summary of a finished game

  const where = settings.neutralSite ? "Neutral field" : `at ${home.name}`;
  const note = h("p", { className: "muted" }, `${where} · seed ${settings.seed}`);

  function playRow(e: PlayEvent, showScore: boolean): HTMLElement {
    if (e.type === "periodEnd") return h("li", { className: "period" }, describe(e));
    const when = `${periodName(e.quarter)}${e.quarter > 4 && e.clock === 0 ? "" : ` ${formatClock(e.clock)}`}`;
    const detail = showScore ? `${away.abbr} ${e.score[1]}, ${home.abbr} ${e.score[0]}` : situation(e, teams);
    return h(
      "li",
      { style: `border-left-color:${teamColor(teams[e.offense])}` },
      h("small", {}, [when, detail].filter(Boolean).join(" · ")),
      describe(e),
    );
  }

  const place = (side: 0 | 1) => {
    const rank = settings.ranks?.[side];
    return rank !== undefined && rank <= 25 ? `#${rank} ` : "";
  };

  /** The score, and the situation about to be played. */
  function drawScorebug(): void {
    const last = events[shown - 1];
    const next = events[shown];
    const score = last ? last.score : [0, 0];
    // live games show the timeouts each team has left in the half (regulation only; the next half starts with three)
    const showTimeouts = settings.live && !summary && (next ?? last)!.quarter <= 4;
    const left = last ? (last.type === "periodEnd" && last.quarter === 2 ? [3, 3] : last.timeouts) : events[0].timeouts;
    const team = (side: 0 | 1) => {
      const color = teamColor(teams[side]);
      const hasBall = next && next.type !== "periodEnd" && next.offense === side;
      const element = h(
        "div",
        { className: `team${settings.openTeam ? " link" : ""}`, style: `background:${color};color:${textOn(color)}` },
        logo(teams[side]),
        h("span", { className: "name" }, `${place(side)}${teams[side].name}${hasBall ? " ●" : ""}`),
        ...(showTimeouts ? [timeoutPips(left[side])] : []),
        h("span", { className: "score" }, String(score[side])),
      );
      if (settings.openTeam) element.onclick = () => settings.openTeam!(teams[side].id);
      return element;
    };
    let clock = "Final";
    let detail = last && last.quarter > 4 ? periodName(last.quarter) : "";
    if (next) {
      clock = `${periodName(next.quarter)}${next.quarter > 4 && next.clock === 0 ? "" : ` ${formatClock(next.clock)}`}`;
      detail = next.type === "kickoff" ? "Kickoff" : situation(next, teams);
    }
    scorebug.replaceChildren(team(1), team(0), h("div", { className: "status" }, h("span", {}, clock), h("span", {}, detail), ...(settings.broadcast ? [h("span", { className: "airing" }, `${settings.broadcast.day} ${settings.broadcast.time} ET · ${settings.broadcast.channel}`)] : [])));
  }

  /** The latest plays as bars on a field; it goes away with the live feed once the game is over. */
  function drawChart(): void {
    chart.replaceChildren(...(settings.live && !summary ? [driveChart(events, shown, teams, settings.neutralSite)] : []));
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
    if (actors) {
      const lines = playerBox(events.slice(0, shown), actors.slice(0, shown));
      for (const side of [1, 0] as const) {
        const tables = playerTables(lines[side]);
        if (!tables.length) continue;
        // closed by default, like the play by play; the choice is kept while a live game redraws
        const box = h("details", { className: "card" }, h("summary", {}, `${teams[side].name} players`),
          ...tables.map((t) => h("div", {}, h("h4", {}, t.title), table([t.header, ...t.rows]))));
        box.open = playersOpen[side];
        box.ontoggle = () => (playersOpen[side] = box.open);
        stats.append(box);
      }
    }
    if (shown === events.length) {
      const lines = actors ? playerBox(events, actors) : undefined;
      shareSlot.replaceChildren(shareButton(() => gameCard({
        teams, events, neutralSite: settings.neutralSite, seed: settings.seed, ranks: settings.ranks, label: settings.label, players: lines, describe,
      }), `${away.abbr}-at-${home.abbr}`));
      stats.append(card("Scoring", h("ul", { className: "plays" }, ...scoringPlays(events).map((e) => playRow(e, true)))));
    }
  }

  function draw(): void {
    drawScorebug();
    drawChart();
    drawStats();
  }

  function stop(): void {
    window.clearTimeout(timer);
    timer = undefined;
  }

  /** Once the game is over the plays are read by drive. */
  const byDrive = () => driveView(events, teams, (e) => playRow(e, false));

  /** The page of a finished game: score, stats, the play by play by drive (closed), and the share button. */
  function finish(): void {
    stop();
    shown = events.length;
    summary = true;
    root.classList.remove("livegame");
    const all = h("details", { className: "card" }, h("summary", {}, "Play by play"), byDrive());
    root.replaceChildren(note, scorebug, stats, all, shareSlot);
    draw();
  }

  /** The last play is on the screen: the chart says FINAL and the timing controls give way to a button that finishes the game. */
  function ending(): void {
    stop();
    controls?.replaceWith(h("button", { className: "primary finish", onclick: finish }, "Finish game"));
    draw();
  }

  function advance(): void {
    feed.prepend(playRow(events[shown++], false));
    if (shown === events.length) ending();
    else draw();
  }

  if (settings.live) {
    let paused = false;
    const live = liveControls({
      pause: () => {
        paused = !paused;
        if (paused) stop();
        else schedule();
        return paused;
      },
      skip: finish,
      retime: () => {
        if (!paused) schedule();
      },
    });
    /** Wait, show the next play, repeat. Calling it again restarts the wait. */
    function schedule(): void {
      stop();
      const beat = shown > 0 && live.extraPause() && deservesPause(events, shown - 1);
      timer = window.setTimeout(() => {
        advance();
        if (shown < events.length) schedule();
      }, live.milliseconds() + (beat ? EXTRA_PAUSE_MILLISECONDS : 0));
    }
    controls = live.element;
    const feedCard = card("Play by play", feed);
    feedCard.classList.add("feedcard");
    root.classList.add("livegame");
    root.append(note, scorebug, controls, chart, feedCard, stats, shareSlot);
    draw();
    schedule();
  } else {
    const all = h("details", { className: "card" }, h("summary", {}, "Play by play"), byDrive());
    root.append(note, scorebug, stats, all, shareSlot);
    shown = events.length;
    draw();
  }
  return stop;
}
