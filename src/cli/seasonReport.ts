/** Text report of a finished season. */
import type { Team } from "../engine/types.ts";
import { champion, conferenceTable, topOfPoll } from "../season/summary.ts";
import type { GameRecord, SeasonFormat, SeasonState } from "../season/types.ts";
import { table } from "./format.ts";

export function seasonReport(season: SeasonState, format: SeasonFormat, teams: Map<string, Team>): string {
  const name = (id: string) => teams.get(id)!.name;
  const line = (r: GameRecord) =>
    `${name(r.away)} ${r.score[1]}, ${name(r.home)} ${r.score[0]}${r.label ? `  (${r.label})` : ""}`;
  const stage = (id: string) => season.records.filter((r) => r.stage === id);
  const out: string[] = [];

  for (const conference of season.alignment.conferences) {
    const rows = conferenceTable(season, format, conference).map((r) => [name(r.team), r.conference, r.overall]);
    out.push(`${conference.name}\n` + table([["", "Conf", "All"], ...rows]));
  }
  if (format.playoff.championships) out.push("Conference championships\n" + stage("championships").map(line).join("\n"));
  const nfl = format.playoff.key === "nfl";
  out.push(
    (nfl ? "Power ranking going into the playoff\n" : "Poll going into the playoff\n") +
      table(topOfPoll(season, nfl ? 32 : 25).map((r) => [r.rank, name(r.team), r.record])),
  );
  for (const { id, name: title } of format.playoff.rounds) {
    if (format.playoff.bowls?.before === id) out.push("New Year's Six bowls\n" + stage("bowls").map(line).join("\n"));
    out.push(`${title}\n` + stage(id).map(line).join("\n"));
  }
  const winner = champion(season);
  if (winner) out.push(`${name(winner)} are the ${season.year} ${nfl ? "Super Bowl" : "national"} champions.`);
  return out.join("\n\n");
}
