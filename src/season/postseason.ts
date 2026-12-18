/** The conference championship stage and the 12-team College Football Playoff stages. */
import { championshipTeams } from "./standings.ts";
import type { GameRecord, ScheduledGame, SeasonState, Stage } from "./types.ts";

export const regularRecords = (records: GameRecord[]) => records.filter((r) => r.stage.startsWith("week-"));

export const conferenceChampionships: Stage = {
  id: "championships",
  name: "Conference championships",
  poll: true,
  games(season, format) {
    const played = regularRecords(season.records);
    return season.alignment.conferences.flatMap((conference) => {
      const [home, away] = championshipTeams(conference, format.standings(played, conference, season.seed));
      return home && away
        ? [{ id: `championship-${conference.id}`, stage: "championships", home, away, neutral: true, conference: false, label: `${conference.name} Championship` }]
        : [];
    });
  },
};

export interface Playoff {
  /** seed 1 first */
  seeds: string[];
  champions: string[];
}

/**
 * Seeds the 12-team field from the latest poll, the one made after the conference
 * championships: the five highest-ranked conference champions get in, the
 * highest-ranked others fill the rest, and everyone is seeded by ranking.
 */
export function playoffField(season: SeasonState, size = 12, automatic = 5): Playoff {
  const ranked = season.polls.at(-1)!;
  const champions = season.records.filter((r) => r.stage === "championships").map((r) => r.winner);
  const byRank = (a: string, b: string) => ranked.indexOf(a) - ranked.indexOf(b);
  const auto = [...champions].sort(byRank).slice(0, automatic);
  const atLarge = ranked.filter((t) => !auto.includes(t)).slice(0, size - auto.length);
  return { seeds: [...auto, ...atLarge].sort(byRank), champions };
}

export interface PlayoffBowls {
  quarterfinals: string[];
  semifinals: string[];
  final: string;
}

/** The first round is played at the higher seed's campus; later rounds are at neutral sites. */
export function playoffStages(bowls: PlayoffBowls): Stage[] {
  const seeds = (season: SeasonState) => playoffField(season).seeds;
  const winner = (season: SeasonState, id: string) => season.records.find((r) => r.id === id)!.winner;
  const game = (stage: string, id: string, a: string, b: string, order: string[], label: string, neutral = true): ScheduledGame => {
    const [home, away] = order.indexOf(a) < order.indexOf(b) ? [a, b] : [b, a];
    return { id, stage, home, away, neutral, conference: false, label };
  };

  // the bracket: 1 meets the 8/9 winner, 2 the 7/10, 3 the 6/11 and 4 the 5/12
  const first = [[5, 12], [6, 11], [7, 10], [8, 9]];
  const quarters = [[1, "8v9"], [2, "7v10"], [3, "6v11"], [4, "5v12"]] as const;
  const firstId = (high: number, low: number) => `cfp-first-${high}v${low}`;
  const quarterId = (seed: number) => `cfp-quarter-${seed}`;
  const semiId = (n: number) => `cfp-semi-${n}`;

  return [
    {
      id: "cfp-first-round",
      poll: false,
      name: "Playoff first round",
      games: (season) => {
        const order = seeds(season);
        return first.map(([high, low]) =>
          game("cfp-first-round", firstId(high, low), order[high - 1], order[low - 1], order, "College Football Playoff First Round", false),
        );
      },
    },
    {
      id: "cfp-quarterfinals",
      poll: false,
      name: "Playoff quarterfinals",
      games: (season) => {
        const order = seeds(season);
        return quarters.map(([seed, opponent], i) => {
          const [high, low] = opponent.split("v").map(Number);
          return game("cfp-quarterfinals", quarterId(seed), order[seed - 1], winner(season, firstId(high, low)), order, bowls.quarterfinals[i]);
        });
      },
    },
    {
      id: "cfp-semifinals",
      poll: false,
      name: "Playoff semifinals",
      games: (season) => {
        const order = seeds(season);
        return [[1, 4], [2, 3]].map(([a, b], i) =>
          game("cfp-semifinals", semiId(i + 1), winner(season, quarterId(a)), winner(season, quarterId(b)), order, bowls.semifinals[i]),
        );
      },
    },
    {
      id: "cfp-final",
      poll: false,
      name: "National championship",
      games: (season) => [
        game("cfp-final", "cfp-final", winner(season, semiId(1)), winner(season, semiId(2)), seeds(season), bowls.final),
      ],
    },
  ];
}
