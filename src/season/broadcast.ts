/**
 * Which TV window and channel each NFL game gets. Pure, and random but repeatable (the season seed and the week).
 *
 * 1. Every game of the week gets a priority: how good the two teams are (win percentage going in, with the strength
 *    filter's belief standing in for the games not yet played) plus each team's "brand" (fitted from the real
 *    prime-time schedules, scripts/fit_broadcast.py), and a little noise.
 * 2. The slots take turns picking, in a random order that favors Sunday night, then the late Sunday game, then Monday
 *    night, then Thursday night. Each takes the best games it may show.
 * 3. In the last week the priority is what the game decides (a division title, a place in the playoff), and the late
 *    windows take those games.
 * 4. CBS shows AFC games and FOX NFC games, and an interconference game goes to the visiting team's network. A late
 *    window can cross-flex a few games from the other conference.
 */
import { createRng, random, type Rng } from "../engine/rng.ts";
import { gaussian, type Beliefs } from "./kalman.ts";
import { divisionOrder, nflStandings } from "./nflStandings.ts";
import type { Broadcast, GameRecord, ScheduledGame, SeasonState } from "./types.ts";

/** data/nfl/broadcast.json */
export interface BroadcastData {
  priorGames: number;
  weights: { meanWin: number; minWin: number };
  brand: Record<string, number>;
  /** average games per week in each window, by era (from the year given) */
  capacity: { from: number; [window: string]: number }[];
}

type Window = "thu" | "sun" | "mon" | "late425" | "late405" | "intl" | "early";

// How likely each slot is to pick first (set by hand: Sunday night most, then the late Sunday game, Monday and Thursday night).
const FIRST_PICK: Record<string, number> = { sun: 5, late425: 3, mon: 2, thu: 1.2, late405: 0.6 };
const NOISE = 0.35; // standard deviation of the luck in a game's priority (the scale is log-odds, like the weights)
const STAKES = 1.2; // what a game that decides something adds, in the last week
const CROSS_FLEX = 2; // games a week that may go to the other conference's network
const SPREAD = 7.4; // points of strength per unit of log-odds of winning: 13.5 points of game spread

/** Teams on Pacific time: 1:00 PM Eastern is 10:00 AM for them, so the NFL does not put their home games there. */
const PACIFIC = new Set(["seattle-seahawks", "san-francisco-49ers", "los-angeles-rams", "los-angeles-chargers", "las-vegas-raiders"]);

const TV = { cbs: "CBS", fox: "FOX", nbc: "NBC", espn: "ESPN", abc: "ABC", prime: "Prime Video", nflnet: "NFL Network" };

/** Networks of the prime-time windows in a season. */
function primetime(year: number) {
  return {
    thu: year >= 2022 ? TV.prime : TV.nflnet,
    sun: year >= 2006 ? TV.nbc : TV.espn,
    mon: year >= 2006 ? TV.espn : TV.abc,
  };
}

const winChance = (mu: number) => 1 / (1 + Math.exp(-mu / SPREAD));

/** A team's win percentage so far, with its believed strength counting as a few games. */
function winPercent(team: string, records: GameRecord[], beliefs: Beliefs | undefined, prior: number): number {
  const games = records.filter((r) => r.home === team || r.away === team);
  const points = games.reduce((sum, r) => sum + (r.winner === team ? 1 : r.winner === "" ? 0.5 : 0), 0);
  const expected = beliefs?.[team] ? winChance(beliefs[team].mu) : 0.5;
  return (points + prior * expected) / (games.length + prior);
}

const conferenceOf = (season: SeasonState) =>
  new Map(season.alignment.conferences.flatMap((c) => c.teams.map((t) => [t, c.id] as const)));

/** CBS for the AFC and FOX for the NFC; an interconference game goes with the visitor. */
function baseNetwork(game: ScheduledGame, conf: Map<string, string>): "cbs" | "fox" {
  return conf.get(game.away) === "afc" ? "cbs" : "fox";
}

/** What the last week's games decide: a division title between the top two, or a place on the playoff line. */
function stakes(game: ScheduledGame, season: SeasonState, records: GameRecord[], conf: Map<string, string>): number {
  const place = new Map<string, number>();
  for (const c of season.alignment.conferences) nflStandings(records, c, season.seed).forEach((t, i) => place.set(t, i + 1));
  const line = (t: string) => ((place.get(t) ?? 99) >= 4 && (place.get(t) ?? 99) <= 9 ? 1 : 0.2);
  let value = (line(game.home) + line(game.away)) / 2;
  for (const c of season.alignment.conferences) {
    for (const [name, teams] of Object.entries(c.divisions ?? {})) {
      if (!teams.includes(game.home) || !teams.includes(game.away)) continue;
      const top = divisionOrder(records, c, name, season.seed).slice(0, 2);
      if (top.includes(game.home) && top.includes(game.away)) value += 1;
    }
  }
  return value;
}

function weightedOrder(slots: Window[], rng: Rng): Window[] {
  const left = [...slots];
  const order: Window[] = [];
  while (left.length) {
    const total = left.reduce((sum, w) => sum + FIRST_PICK[w], 0);
    let at = random(rng) * total;
    let index = 0;
    while (index < left.length - 1 && at >= FIRST_PICK[left[index]]) at -= FIRST_PICK[left[index++]];
    order.push(...left.splice(index, 1));
  }
  return order;
}

const TIMES: Record<Window, { day: Broadcast["day"]; time: string }> = {
  thu: { day: "Thu", time: "8:15 PM" },
  sun: { day: "Sun", time: "8:20 PM" },
  mon: { day: "Mon", time: "8:15 PM" },
  late425: { day: "Sun", time: "4:25 PM" },
  late405: { day: "Sun", time: "4:05 PM" },
  intl: { day: "Sun", time: "9:30 AM" },
  early: { day: "Sun", time: "1:00 PM" },
};

/**
 * The week's games with a window and channel each. `week` counts from 1; `last` is true in the final week of the
 * regular season. `records` are the games played before this week.
 */
export function broadcastWeek(games: ScheduledGame[], week: number, last: boolean, season: SeasonState, data: BroadcastData): ScheduledGame[] {
  const rng = createRng(`${season.seed}:broadcast:${week}`);
  const conf = conferenceOf(season);
  const records = season.records;
  const era = [...data.capacity].reverse().find((e) => e.from <= season.year) ?? data.capacity[0];
  const nets = primetime(season.year);
  const wp = (t: string) => winPercent(t, records, season.beliefs, data.priorGames);

  const priority = new Map<string, number>();
  for (const g of games) {
    const [a, b] = [wp(g.home), wp(g.away)];
    const quality = data.weights.meanWin * ((a + b) / 2 - 0.5) + data.weights.minWin * (Math.min(a, b) - 0.5);
    const brand = (data.brand[g.home] ?? 0) + (data.brand[g.away] ?? 0);
    const base = last ? 0.4 * quality + STAKES * stakes(g, season, records, conf) : quality;
    priority.set(g.id, base + brand + NOISE * gaussian(rng));
  }

  // capacities: the real number of games a window held that era, never more than the week has
  const count = (key: string, max = Infinity) => Math.min(max, Math.round(era[key] ?? 0));
  const caps: Partial<Record<Window, number>> = last
    ? { sun: 1, late425: 2, late405: 2 }
    : { thu: week === 1 || week >= 18 ? (week === 1 ? 1 : 0) : count("thu", 1), sun: 1, mon: count("mon", 2), late425: count("late425"), late405: count("late405") };
  const slotOf = new Map<string, { window: Window; channel: string }>();
  const free = new Set(games.map((g) => g.id));
  const byId = new Map(games.map((g) => [g.id, g]));
  // international games open the day (only games on neutral fields, when the era had them)
  if (!last && (era.intl ?? 0) >= 0.05) {
    for (const g of games) if (g.neutral && free.size > 12) { slotOf.set(g.id, { window: "intl", channel: TV.nflnet }); free.delete(g.id); }
  }

  // the doubleheader network shows the 4:25 games and the other one the 4:05 games; they alternate by week
  const doubleheader: "cbs" | "fox" = (week + Math.floor(random(rng) * 2)) % 2 === 0 ? "cbs" : "fox";
  const other = doubleheader === "cbs" ? "fox" : "cbs";
  let flexed = 0;
  const slots: Window[] = [];
  for (const [w, n] of Object.entries(caps) as [Window, number][]) if (n > 0) slots.push(w);
  const order = weightedOrder(slots, rng);
  if (week === 1 && order.includes("thu")) order.unshift(...order.splice(order.indexOf("thu"), 1)); // the opener picks first
  for (const window of order) {
    const n = Math.min(caps[window]!, free.size);
    const network = window === "late425" ? doubleheader : window === "late405" ? other : undefined;
    for (let i = 0; i < n; i++) {
      const candidates = [...free].map((id) => byId.get(id)!).filter((g) => {
        if (!network) return true;
        const own = baseNetwork(g, conf) === network;
        const sameConference = conf.get(g.home) === conf.get(g.away);
        return own || (sameConference && flexed < CROSS_FLEX); // the cross-flex
      });
      if (!candidates.length) break;
      const pick = candidates.reduce((best, g) => (priority.get(g.id)! > priority.get(best.id)! ? g : best));
      if (network && baseNetwork(pick, conf) !== network) flexed += 1;
      const channel = network ? TV[network] : window === "sun" ? nets.sun : window === "mon" ? nets.mon : nets.thu;
      slotOf.set(pick.id, { window, channel });
      free.delete(pick.id);
    }
  }
  // everything left is the 1:00 window on the visitor's network, except a game at a Pacific time team, which waits for the
  // late window of the network that shows it (4:25 on the doubleheader network, 4:05 on the other)
  return games.map((g): ScheduledGame => {
    const network = baseNetwork(g, conf);
    const late: Window = network === doubleheader ? "late425" : "late405";
    const slot = slotOf.get(g.id) ?? { window: PACIFIC.has(g.home) ? late : ("early" as Window), channel: TV[network] };
    return { ...g, broadcast: { ...TIMES[slot.window], channel: slot.channel } };
  });
}

// Playoff windows, least to most prestigious; "conf" is CBS for an AFC game and FOX for an NFC game.
const PLAYOFF_SLOTS: Record<string, [Broadcast["day"], string, string][]> = {
  "nfl-wild-card-4": [["Sat", "4:30 PM", "conf"], ["Sun", "1:00 PM", "conf"], ["Sat", "8:15 PM", TV.nbc], ["Sun", "4:30 PM", "conf"]],
  "nfl-wild-card": [["Sat", "4:30 PM", "conf"], ["Sun", "1:00 PM", "conf"], ["Sat", "8:15 PM", TV.prime], ["Sun", "4:30 PM", "conf"], ["Sun", "8:15 PM", TV.nbc], ["Mon", "8:15 PM", TV.espn]],
  "nfl-divisional-old": [["Sat", "4:30 PM", "conf"], ["Sun", "1:00 PM", "conf"], ["Sat", "8:15 PM", TV.nbc], ["Sun", "4:30 PM", "conf"]], // 12-team era: Saturday and Sunday pairs
  "nfl-divisional": [["Sat", "4:30 PM", "conf"], ["Sun", "3:00 PM", "conf"], ["Sat", "8:15 PM", TV.nbc], ["Sun", "6:30 PM", "conf"]],
};

/** Super Bowl networks since 2022 (CBS, FOX and NBC rotate); earlier years follow the same rotation roughly. */
const superBowlChannel = (year: number) => (year >= 2026 ? `${TV.espn}/${TV.abc}` : [TV.fox, TV.cbs, TV.fox, TV.nbc][((year - 2022) % 4 + 4) % 4] ?? TV.cbs);

/** A playoff round's games with windows: the better games get the later windows, and conference championships and the Super Bowl are fixed. */
export function broadcastPlayoff(games: ScheduledGame[], round: string, season: SeasonState, data: BroadcastData): ScheduledGame[] {
  const conf = conferenceOf(season);
  const channel = (g: ScheduledGame) => TV[baseNetwork({ ...g, away: g.home }, conf)]; // a conference's own network (the home side is the better seed)
  if (round === "nfl-super-bowl") return games.map((g) => ({ ...g, broadcast: { day: "Sun", time: "6:30 PM", channel: superBowlChannel(season.year) } }));
  if (round === "nfl-conference") return games.map((g) => (conf.get(g.home) === "afc"
    ? { ...g, broadcast: { day: "Sun" as const, time: "3:00 PM", channel: TV.cbs } }
    : { ...g, broadcast: { day: "Sun" as const, time: "6:30 PM", channel: TV.fox } }));
  const slots = PLAYOFF_SLOTS[round === "nfl-wild-card" && games.length === 4 ? "nfl-wild-card-4" : round === "nfl-divisional" && season.year < 2020 ? "nfl-divisional-old" : round] ?? [];
  const quality = (g: ScheduledGame) => [g.home, g.away].reduce((sum, t) => sum + winPercent(t, season.records, season.beliefs, data.priorGames) + (data.brand[t] ?? 0), 0);
  const ranked = [...games].sort((a, b) => quality(a) - quality(b) || a.id.localeCompare(b.id));
  // a Pacific time host does not play at 1:00 PM Eastern: it swaps windows with the next game (the one before, for the last)
  const early = slots.findIndex(([, time]) => time === "1:00 PM");
  if (early >= 0 && early < ranked.length && PACIFIC.has(ranked[early].home)) {
    const other = early + 1 < ranked.length ? early + 1 : early - 1;
    if (other >= 0 && !PACIFIC.has(ranked[other].home)) [ranked[early], ranked[other]] = [ranked[other], ranked[early]];
  }
  // the best games take the best windows; the games come back in kickoff order, as a schedule lists them
  return byKickoff(ranked.map((g, i) => {
    const [day, time, who] = slots[i] ?? ["Sun", "1:00 PM", "conf"];
    return { ...g, broadcast: { day, time, channel: who === "conf" ? channel(g) : who } };
  }));
}

const DAYS = ["Thu", "Fri", "Sat", "Sun", "Mon"];
/** Minutes from Thursday 0:00 to the kickoff; games with no broadcast come last. */
export function kickoff(game: ScheduledGame): number {
  const b = game.broadcast;
  if (!b) return Infinity;
  const [, hour, minute, half] = /(\d+):(\d+) (AM|PM)/.exec(b.time)!;
  return DAYS.indexOf(b.day) * 1440 + ((Number(hour) % 12) + (half === "PM" ? 12 : 0)) * 60 + Number(minute);
}

/** Games in kickoff order (games with the same kickoff keep their order). */
export const byKickoff = <G extends ScheduledGame>(games: G[]): G[] => [...games].sort((a, b) => kickoff(a) - kickoff(b));
