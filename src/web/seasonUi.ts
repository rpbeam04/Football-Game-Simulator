/** What every tab of the season screen shares. */
import type { GameRecord, ScheduledGame } from "../season/types.ts";
import type { Session } from "./seasonSession.ts";

export type Tab = "games" | "polls" | "standings" | "stats" | "bracket" | "teams";
export type TeamView = "schedule" | "roster" | "stats" | "polls";

export interface Ui {
  tab: Tab;
  /** the stage shown on the games tab */
  stage: number;
  /** "all", "top25" or a conference id */
  filter: string;
  /** which poll the polls tab shows */
  /** null follows the latest poll */
  poll: number | null;
  conference: string;
  statsMode: "national" | "conference" | "team" | "players";
  category: string;
  playerCategory: string;
  team: string;
  /** the team shown on the teams tab, and which part of its page */
  teamPage: string;
  teamView: TeamView;
  showAll: boolean;
  /** upcoming games chosen to be watched live */
  watch: Set<string>;
}

export interface Ctx {
  session: Session;
  ui: Ui;
  /** watching is only offered when the season is played week by week */
  weekly: boolean;
  redraw: () => void;
  open: (game: ScheduledGame | GameRecord) => void;
  /** goes to a team's page */
  openTeam: (team: string) => void;
}

import { h } from "./dom.ts";

/** A labeled dropdown that redraws the screen when changed. */
export function select(options: [string, string][], value: string, change: (value: string) => void, label: string): HTMLSelectElement {
  const element = h("select", { ariaLabel: label }, ...options.map(([v, text]) => h("option", { value: v }, text)));
  element.value = value;
  element.onchange = () => change(element.value);
  return element;
}
