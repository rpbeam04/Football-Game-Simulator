/**
 * The NFL playoff: each conference sends its division winners and the best other teams (seven since 2020, six before),
 * seeded by record. The bye seeds wait out the wild-card round, and every later round is reseeded: the best remaining
 * seed hosts the worst. The Super Bowl is on a neutral field. Seeds of the field are numbered AFC first, then NFC, so a
 * seed's place in the list also says which conference it is in.
 */
import { slotTeam, type Match, type Playoff, type Postseason, type Round, type Slot } from "./postseason.ts";
import { isRegular } from "./summary.ts";
import type { ScheduledGame, SeasonFormat, SeasonState, Stage } from "./types.ts";

const ROUND = {
  wildCard: { id: "nfl-wild-card", name: "Wild card round" },
  divisional: { id: "nfl-divisional", name: "Divisional round" },
  conference: { id: "nfl-conference", name: "Conference championships" },
  superBowl: { id: "nfl-super-bowl", name: "Super Bowl" },
};

/** Teams per conference in the playoff that season. */
export const nflPlayoffTeams = (year: number) => (year >= 2020 ? 7 : 6);

export function nflPostseason(year: number): Postseason {
  const perConference = nflPlayoffTeams(year);
  const matches: Match[] = [];
  const seed = (n: number): Slot => ({ seed: n });
  const ranked = (among: string[], rank: number): Slot => ({ among, rank });
  const conferences = ["AFC", "NFC"];
  const block = perConference === 7 ? 3 : 2; // rows one conference takes in the drawing
  conferences.forEach((conference, c) => {
    const y = c * block;
    const at = (n: number) => c * perConference + n; // seed n of this conference in the field
    const id = (round: string, tag: string) => `nfl-${round}-${conference.toLowerCase()}-${tag}`;
    // wild card: 2v7 (only with seven teams), 3v6 and 4v5
    const pairs = perConference === 7 ? [[2, 7], [3, 6], [4, 5]] : [[3, 6], [4, 5]];
    const wild = pairs.map(([hi, lo], i) => {
      const m: Match = { id: id("wc", `${hi}v${lo}`), stage: ROUND.wildCard.id, tag: `${conference} ${hi}/${lo}`, label: `${conference} Wild Card`, a: seed(at(hi)), b: seed(at(lo)), neutral: false, row: y + i };
      matches.push(m);
      return m.id;
    });
    // divisional: the top seed meets the worst seed left, the other bye (if any) and the other winners meet each other
    const divisional: Match[] =
      perConference === 7
        ? [
            { id: id("div", "1"), stage: ROUND.divisional.id, tag: `${conference} 1 seed`, label: `${conference} Divisional`, a: seed(at(1)), b: ranked(wild, 3), neutral: false, row: y + 0.5 },
            { id: id("div", "2"), stage: ROUND.divisional.id, tag: `${conference} other`, label: `${conference} Divisional`, a: ranked(wild, 1), b: ranked(wild, 2), neutral: false, row: y + 1.5 },
          ]
        : [
            { id: id("div", "1"), stage: ROUND.divisional.id, tag: `${conference} 1 seed`, label: `${conference} Divisional`, a: seed(at(1)), b: ranked(wild, 2), neutral: false, row: y },
            { id: id("div", "2"), stage: ROUND.divisional.id, tag: `${conference} 2 seed`, label: `${conference} Divisional`, a: seed(at(2)), b: ranked(wild, 1), neutral: false, row: y + 1 },
          ];
    matches.push(...divisional);
    const ids = divisional.map((m) => m.id);
    matches.push({ id: id("conf", "final"), stage: ROUND.conference.id, tag: `${conference} Championship`, label: `${conference} Championship`, a: ranked(ids, 1), b: ranked(ids, 2), neutral: false, row: y + (block - 1) / 2 });
  });
  matches.push({
    id: "nfl-super-bowl", stage: ROUND.superBowl.id, tag: "Super Bowl", label: "Super Bowl",
    a: { winner: "nfl-conf-afc-final" }, b: { winner: "nfl-conf-nfc-final" }, neutral: true,
  });
  const rounds: Round[] = [ROUND.wildCard, ROUND.divisional, ROUND.conference, ROUND.superBowl];
  return {
    key: "nfl", name: `${perConference * 2}-team NFL playoff`, size: perConference * 2, automatic: 0, championships: false,
    description: `The four division winners and the best ${perConference - 4} other teams of each conference, seeded by record.${perConference === 7 ? " The top seed has a bye" : " The top two seeds have byes"}; each round is reseeded and the Super Bowl is on a neutral field.`,
    rounds, matches,
  };
}

/** Each conference's seeds in order, AFC first: the field of the bracket. */
export function nflField(season: SeasonState, format: SeasonFormat, spec: Postseason): Playoff {
  const regular = season.records.filter(isRegular);
  const perConference = spec.size / 2;
  const seeds = season.alignment.conferences.flatMap((c) => format.standings(regular, c, season.seed).slice(0, perConference));
  return { seeds, champions: [] };
}

/** The stages that play the bracket, one per round. */
export function nflPlayoffStages(spec: Postseason): Stage[] {
  return spec.rounds.map((round): Stage => ({
    id: round.id,
    name: round.name,
    poll: false,
    games: (season, format) => {
      const seeds = nflField(season, format, spec).seeds;
      const team = (slot: Slot) => slotTeam(slot, seeds, (id) => season.records.find((r) => r.id === id)?.winner)!;
      return spec.matches.filter((m) => m.stage === round.id).map((m): ScheduledGame => {
        const [a, b] = [team(m.a), team(m.b)];
        const [home, away] = seeds.indexOf(a) < seeds.indexOf(b) ? [a, b] : [b, a];
        return { id: m.id, stage: round.id, home, away, neutral: m.neutral, conference: false, label: m.label };
      });
    },
  }));
}
