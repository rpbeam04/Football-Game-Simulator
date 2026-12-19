/** The New Year's Six bowls: which bowls host playoff games in a year, and which teams the other bowls take. */

export const NY6 = ["Rose Bowl", "Sugar Bowl", "Orange Bowl", "Cotton Bowl", "Peach Bowl", "Fiesta Bowl"];

/** The bowls that hosted the semifinals of each playoff-era year, semifinal 1 first. */
const REAL_SEMIFINALS: Record<number, [string, string]> = {
  2014: ["Rose Bowl", "Sugar Bowl"], 2015: ["Orange Bowl", "Cotton Bowl"], 2016: ["Peach Bowl", "Fiesta Bowl"],
  2017: ["Rose Bowl", "Sugar Bowl"], 2018: ["Orange Bowl", "Cotton Bowl"], 2019: ["Peach Bowl", "Fiesta Bowl"],
  2020: ["Rose Bowl", "Sugar Bowl"], 2021: ["Orange Bowl", "Cotton Bowl"], 2022: ["Peach Bowl", "Fiesta Bowl"],
  2023: ["Rose Bowl", "Sugar Bowl"], 2024: ["Orange Bowl", "Cotton Bowl"], 2025: ["Fiesta Bowl", "Peach Bowl"],
};

/** The semifinal bowls of a year; years with no real semifinals (2026 on, or before 2014) use a placeholder pair. */
export const semifinalBowls = (year: number): [string, string] => REAL_SEMIFINALS[year] ?? ["Orange Bowl", "Sugar Bowl"];

/** The four NY6 bowls that host quarterfinals in the 12 and 24 team formats: the ones that do not host semifinals. */
export const quarterfinalBowls = (year: number): string[] => {
  const semis = semifinalBowls(year);
  return ["Fiesta Bowl", "Cotton Bowl", "Peach Bowl", "Rose Bowl", "Orange Bowl", "Sugar Bowl"].filter((b) => !semis.includes(b)).slice(0, 4);
};

export type BowlRules = "bcs" | "cfp";

/** The bowls played in the bowl week of a format (the NY6 bowls that host no playoff game). */
export const bowlWeek = (rules: BowlRules, year: number): string[] =>
  rules === "bcs" ? ["Rose Bowl", "Sugar Bowl", "Orange Bowl", "Fiesta Bowl"] : NY6.filter((b) => !semifinalBowls(year).includes(b));

/** One side of a bowl: the best-ranked team of these conferences, or anyone ("at-large") when the list is empty. */
type Tie = string[];

const TIE_INS: Record<BowlRules, Record<string, [Tie, Tie]>> = {
  // champions of the conferences, in the order they are tried (the Big East stood in for the ACC's slot only in the Orange Bowl's tie-in)
  bcs: {
    "Rose Bowl": [["big-ten"], ["pac-12", "pac-10"]],
    "Sugar Bowl": [["sec"], []],
    "Orange Bowl": [["acc", "big-east"], []],
    "Fiesta Bowl": [["big-12"], []],
  },
  // best-ranked team of these conferences ("independent" is Notre Dame)
  cfp: {
    "Rose Bowl": [["big-ten"], ["pac-12", "pac-10"]],
    "Sugar Bowl": [["sec"], ["big-12"]],
    "Orange Bowl": [["acc"], ["big-ten", "sec", "independent"]],
    "Cotton Bowl": [[], []],
    "Peach Bowl": [[], []],
    "Fiesta Bowl": [[], []],
  },
};

const POWER = ["acc", "big-ten", "big-12", "pac-12", "pac-10", "sec", "big-east"];
/** In the CFP era a tie-in only takes a team ranked this high; the BCS tie-ins took the champion. */
const TIE_IN_RANK = 25;
/** The best Group of 5 champion gets a spot if ranked this high (BCS rule; the CFP rule had no limit). */
const GUARANTEE_RANK = { bcs: 12, cfp: 99 };
const MOST_PER_CONFERENCE = 2;

export interface BowlGame {
  bowl: string;
  /** better-ranked team first */
  teams: [string, string];
}

/**
 * Fills the bowls, best-ranked team of a tie-in first. `ranking` is the latest poll, `champions` maps a conference id
 * to its champion, `excluded` are teams already playing for the title, and `conferenceOf` gives a team's conference id
 * ("independent" for none).
 */
export function pickBowls(rules: BowlRules, names: string[], ranking: string[], champions: Map<string, string>, excluded: string[], conferenceOf: (team: string) => string): BowlGame[] {
  const rank = (t: string) => ranking.indexOf(t);
  const used = new Set(excluded);
  const perConference = (c: string) => [...used].filter((t) => conferenceOf(t) === c).length;
  const open = (t: string) => !used.has(t) && (conferenceOf(t) === "independent" || perConference(conferenceOf(t)) < MOST_PER_CONFERENCE);
  const sides = names.map((bowl) => ({ bowl, teams: [undefined, undefined] as (string | undefined)[], ties: TIE_INS[rules][bowl] ?? [[], []] }));
  const take = (t: string | undefined, side: (typeof sides)[number], i: number) => {
    if (!t) return false;
    used.add(t);
    side.teams[i] = t;
    return true;
  };

  // tie-ins: the BCS ones take the conference champion, the CFP ones the best-ranked team of the conferences
  const tied = (conferences: Tie): string | undefined => {
    const pool = rules === "bcs"
      ? conferences.map((c) => champions.get(c)).filter((t): t is string => !!t && open(t))
      : ranking.slice(0, TIE_IN_RANK).filter((t) => conferences.includes(conferenceOf(t)) && open(t));
    return pool.sort((a, b) => rank(a) - rank(b))[0];
  };
  for (const side of sides) side.ties.forEach((conferences, i) => conferences.length && take(tied(conferences), side, i));

  // the best-ranked Group of 5 champion is guaranteed a spot, then the best-ranked teams left fill the rest
  const guaranteed = [...champions.entries()]
    .filter(([c, t]) => !POWER.includes(c) && !used.has(t) && rank(t) < GUARANTEE_RANK[rules])
    .map(([, t]) => t)
    .sort((a, b) => rank(a) - rank(b))[0];
  const groupFiveIn = [...used].some((t) => !POWER.includes(conferenceOf(t)) && conferenceOf(t) !== "independent");
  const empty = sides.flatMap((side) => [0, 1].filter((i) => !side.teams[i]).map((i) => [side, i] as const));
  empty.forEach(([side, i], k) => {
    const wantsGuarantee = guaranteed && !groupFiveIn && k === empty.length - 1 && !used.has(guaranteed);
    take(wantsGuarantee ? guaranteed : ranking.find(open), side, i);
  });
  return sides.map(({ bowl, teams }) => ({ bowl, teams: (teams as string[]).sort((a, b) => rank(a) - rank(b)) as [string, string] }));
}
