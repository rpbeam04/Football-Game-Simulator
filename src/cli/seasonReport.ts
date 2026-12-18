/** Text report of a finished season. */
import type { Team } from "../engine/types.ts";
import { allTeams } from "../season/postseason.ts";
import { naiveStandings } from "../season/standings.ts";
import type { GameRecord, SeasonFormat, SeasonState } from "../season/types.ts";
import { table } from "./format.ts";

export function seasonReport(season: SeasonState, format: SeasonFormat, teams: Map<string, Team>): string {
  const name = (id: string) => teams.get(id)!.name;
  const records = (team: string, only: (r: GameRecord) => boolean) => {
    const games = season.records.filter((r) => only(r) && (r.home === team || r.away === team));
    const wins = games.filter((r) => r.winner === team).length;
    return `${wins}-${games.length - wins}`;
  };
  const regular = (r: GameRecord) => r.stage.startsWith("week-");
  const out: string[] = [];

  for (const conference of season.alignment.conferences) {
    const order = format.standings(season.records.filter(regular), conference, season.seed);
    out.push(
      `${conference.name}\n` +
        table([["", "Conf", "All"], ...order.map((t) => [name(t), records(t, (r) => regular(r) && r.conference), records(t, regular)])]),
    );
  }

  const line = (r: GameRecord) =>
    `${name(r.away)} ${r.score[1]}, ${name(r.home)} ${r.score[0]}${r.label ? `  (${r.label})` : ""}`;
  const stage = (id: string) => season.records.filter((r) => r.stage === id);
  out.push("Conference championships\n" + stage("championships").map(line).join("\n"));

  const regularRecords = season.records.filter((r) => !r.stage.startsWith("cfp-"));
  const ranked = format.ranking(regularRecords, allTeams(season)).slice(0, 25);
  out.push("Top 25 going into the playoff\n" + table(ranked.map((t, i) => [i + 1, name(t), records(t, (r) => !r.stage.startsWith("cfp-"))])));

  for (const [id, title] of [["cfp-first-round", "Playoff first round"], ["cfp-quarterfinals", "Quarterfinals"], ["cfp-semifinals", "Semifinals"], ["cfp-final", "National championship"]]) {
    out.push(`${title}\n` + stage(id).map(line).join("\n"));
  }
  const final = stage("cfp-final")[0];
  if (final) out.push(`${name(final.winner)} are the ${season.year} national champions.`);
  return out.join("\n\n");
}
