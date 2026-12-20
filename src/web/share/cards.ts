/** What goes on each shareable picture: games, series, situations, seasons and many seasons. */
import { boxScore, type TeamStats } from "../../engine/boxScore.ts";
import type { SeriesResult } from "../../engine/series.ts";
import type { GameStart, LeagueId, PlayEvent, Team } from "../../engine/types.ts";
import { shortName } from "../../players/attribute.ts";
import type { PlayerLine, PlayerLines } from "../../players/types.ts";
import type { Aggregate } from "../../season/aggregate.ts";
import { heismanFinalists } from "../../season/heisman.ts";
import { leaders, PLAYER_CATEGORIES, playerTotals } from "../../season/playerStats.ts";
import { CATEGORIES, rankTeams, teamTotals } from "../../season/stats.ts";
import { divisionOrder } from "../../season/nflStandings.ts";
import { nflField } from "../../season/nflPostseason.ts";
import { conferenceChampions, fieldOf } from "../../season/postseason.ts";
import type { GameRecord } from "../../season/types.ts";
import { beforePlayoff, champion, record, text as recordText } from "../../season/summary.ts";
import { formatClock, periodName } from "../../text/describe.ts";
import { statLines } from "../../text/stats.ts";
import { teamColor } from "../dom.ts";
import { ranksBefore, type Session } from "../seasonSession.ts";
import type { CardSpec } from "./canvas.ts";
import { barsPanel, bracketPanel, chipsPanel, columnsPanel, linesPanel, listPanel, scoreboardPanel, scoringFlex, scoringPanel, moreFlex, tablePanel, tilesPanel, type Bar, type Score } from "./panels.ts";

const percent = (part: number, whole: number) => `${((100 * part) / whole).toFixed(1)}%`;
/** two teams in the same color would be unreadable side by side */
const colorsOf = ([a, b]: [Team, Team]): [string, string] => [teamColor(a), teamColor(b) === teamColor(a) ? "#8a8a8a" : teamColor(b)];

// ---- one game

const KEY_STATS = ["Total yards", "Yards per play", "Rush att-yds", "Comp-att", "Pass yards", "3rd down", "Turnovers", "Penalties-yards", "Possession"];

function topPerformers(teams: [Team, Team], lines: [PlayerLines, PlayerLines]): string[][] {
  const best = (players: PlayerLine[], value: (p: PlayerLine) => number) => players.filter((p) => value(p) > 0).sort((a, b) => value(b) - value(a))[0];
  return ([1, 0] as const).map((side) => {
    const players = Object.values(lines[side]);
    const [passer, rusher, receiver, defender] = [
      best(players, (p) => p.passYards), best(players, (p) => p.rushYards), best(players, (p) => p.receivingYards), best(players, (p) => p.tackles + 3 * p.sacks + 3 * p.picks),
    ];
    const abbr = teams[side].abbr;
    return [
      passer && `${abbr}  ${shortName(passer.name)}: ${passer.completions}/${passer.attempts}, ${passer.passYards} yds, ${passer.passTouchdowns} TD${passer.interceptions ? `, ${passer.interceptions} INT` : ""}`,
      rusher && `${abbr}  ${shortName(rusher.name)}: ${rusher.carries} car, ${rusher.rushYards} yds, ${rusher.rushTouchdowns} TD`,
      receiver && `${abbr}  ${shortName(receiver.name)}: ${receiver.receptions} rec, ${receiver.receivingYards} yds, ${receiver.receivingTouchdowns} TD`,
      defender && `${abbr}  ${shortName(defender.name)}: ${defender.tackles} tkl, ${defender.sacks} sacks, ${defender.picks} INT`,
    ].filter((line): line is string => !!line);
  });
}

export interface GameCardInput {
  teams: [Team, Team];
  events: PlayEvent[];
  neutralSite: boolean;
  seed: string;
  ranks?: [number | undefined, number | undefined];
  label?: string;
  players?: [PlayerLines, PlayerLines];
  /** one play in words, with player names when the season has them */
  describe: (e: PlayEvent) => string;
}

/**
 * Every scoring play with the score after its try (the try is a play of its own, so the play's own score is before it),
 * and the play and its try described together.
 */
function scoringSummary(o: GameCardInput): Score[] {
  const [home, away] = o.teams;
  const total = (e?: PlayEvent) => (e ? e.score[0] + e.score[1] : 0);
  const isTry = (e?: PlayEvent) => e?.type === "extraPoint" || e?.type === "twoPoint";
  return o.events.flatMap((e, i, all) => {
    if (isTry(e) || total(e) === total(all[i - 1])) return [];
    const last = isTry(all[i + 1]) ? all[i + 1] : e;
    const side = last.score[0] !== (all[i - 1]?.score[0] ?? 0) ? 0 : 1;
    const when = `${periodName(e.quarter)}${e.quarter > 4 && e.clock === 0 ? "" : ` ${formatClock(e.clock)}`}`;
    return [{
      head: `${when} · ${away.abbr} ${last.score[1]}, ${home.abbr} ${last.score[0]}`,
      text: [o.describe(e), last === e ? "" : `${last.type === "twoPoint" ? "Two-point try" : "Extra point"} ${last.result === "good" ? "good" : "no good"}.`].filter(Boolean).join(" "),
      color: teamColor(o.teams[side]),
      points: total(last) - total(all[i - 1]),
      yards: e.type === "fieldGoal" ? e.yardsToGoal + 17 : e.yards,
    }];
  });
}

export function gameCard(o: GameCardInput): CardSpec {
  const [home, away] = o.teams;
  const box = boxScore(o.events);
  const score = o.events.at(-1)!.score;
  const overtime = box[0].byQuarter.length > 4;
  const place = (side: 0 | 1) => (o.ranks?.[side] !== undefined && o.ranks[side]! <= 25 ? `#${o.ranks[side]}` : undefined);
  const stat = new Map(statLines());
  const lines = (side: 0 | 1) => [o.teams[side].abbr, ...Array.from({ length: overtime ? 5 : 4 }, (_, i) => String(box[side].byQuarter[i] ?? 0)), String(score[side])];
  const tied = score[0] === score[1];
  const winner = score[0] > score[1] ? 0 : 1;
  return {
    title: `${away.name} ${o.neutralSite ? "vs" : "at"} ${home.name}`,
    subtitle: [o.label, tied ? "Final, tie" : "Final", overtime ? "overtime" : "", o.neutralSite ? "neutral field" : ""].filter(Boolean).join(" · "),
    accent: tied ? "#555555" : teamColor(o.teams[winner]),
    teams: [away, home],
    footer: `Seed ${o.seed}`,
    panels: [
      scoreboardPanel([
        { team: away, place: place(1), score: String(score[1]), winner: !tied && winner === 1, quarters: lines(1).slice(1, -1) },
        { team: home, place: place(0), score: String(score[0]), winner: !tied && winner === 0, quarters: lines(0).slice(1, -1) },
      ], `${tied ? "Tie" : "Final"}${overtime ? "/OT" : ""}`),
      tablePanel("Team stats", ["", away.abbr, home.abbr], KEY_STATS.map((label) => [label, stat.get(label)!(box[1]), stat.get(label)!(box[0])]), [2.4, 1, 1]),
      ...(o.players ? [columnsPanel("Top performers", topPerformers(o.teams, o.players), 23)] : []),
      scoringFlex("Scoring", scoringSummary(o)),
    ],
  };
}

// ---- many games and situations

const BIN = 7;
const POINT_BINS: [string, number, number][] = [["0-13", 0, 13], ["14-20", 14, 20], ["21-27", 21, 27], ["28-34", 28, 34], ["35-41", 35, 41], ["42+", 42, 999]];

/** Winning margins in bins of 7, the home team's biggest wins first. */
function marginBars(teams: [Team, Team], result: SeriesResult, colors: [string, string]): Bar[] {
  const margins = result.scores.map(([h, a]) => h - a);
  const top = 4;
  const sideBars = (side: 0 | 1): Bar[] => {
    const wins = margins.map((m) => (side === 0 ? m : -m)).filter((m) => m > 0);
    return Array.from({ length: top }, (_, i) => {
      const count = wins.filter((m) => Math.min(Math.floor((m - 1) / BIN), top - 1) === i).length;
      const from = 1 + i * BIN;
      return { label: `${teams[side].abbr} by ${i === top - 1 ? `${from}+` : `${from}-${from + BIN - 1}`}`, fill: count / margins.length, value: percent(count, margins.length), color: colors[side] };
    });
  };
  const bars = [...sideBars(0).reverse(), ...sideBars(1)];
  const most = Math.max(...bars.map((b) => b.fill), 0.0001);
  return bars.map((b) => ({ ...b, fill: b.fill / most }));
}

export interface SeriesCardInput {
  teams: [Team, Team];
  result: SeriesResult;
  neutralSite: boolean;
  seed: string;
  /** the starting state, when the games began mid-game */
  start?: GameStart;
}

function startDescription(teams: [Team, Team], start: GameStart): string[] {
  const quarter = periodName(start.quarter ?? 1);
  const clock = formatClock(start.clock ?? 900);
  const next = start.ball
    ? `${teams[start.ball.offense].name} ball, ${["1st", "2nd", "3rd", "4th"][start.ball.down - 1]} and ${start.ball.distance}, ${start.ball.yardsToGoal} yards from the goal line`
    : `${teams[start.kickoff ?? 0].name} receives the kickoff`;
  const [a, b] = start.timeouts ?? [3, 3];
  return [`${quarter} · ${clock} left`, `${next} · timeouts ${teams[1].abbr} ${b}, ${teams[0].abbr} ${a}`];
}

export function seriesCard(o: SeriesCardInput): CardSpec {
  const [home, away] = o.teams;
  const { result } = o;
  const n = result.games;
  const colors = colorsOf(o.teams);
  const margins = result.scores.map(([h, a]) => h - a).sort((a, b) => a - b);
  const median = (margins[Math.floor((n - 1) / 2)] + margins[Math.ceil((n - 1) / 2)]) / 2;
  const close = margins.filter((m) => Math.abs(m) <= 8).length;
  const leader = median === 0 ? "Even" : `${(median > 0 ? home : away).abbr} by ${Math.abs(median)}`;
  const average = (side: 0 | 1) => result.average[side].points.toFixed(1);
  const stat = new Map(statLines(1));
  const favorite = result.wins[0] >= result.wins[1] ? 0 : 1;
  const start = o.start;
  return {
    title: start ? `Situation: ${away.name} ${o.neutralSite ? "vs" : "at"} ${home.name}` : `${away.name} ${o.neutralSite ? "vs" : "at"} ${home.name}`,
    subtitle: `${n.toLocaleString()} simulated ${start ? "finishes" : "games"} · ${o.neutralSite ? "neutral field" : `at ${home.name}`}`,
    accent: teamColor(o.teams[favorite]),
    teams: [away, home],
    footer: `Seed ${o.seed}`,
    panels: [
      ...(start
        ? [scoreboardPanel(
            [{ team: away, score: String(start.score?.[1] ?? 0) }, { team: home, score: String(start.score?.[0] ?? 0) }],
            startDescription(o.teams, start)[0],
          ), linesPanel("Starting state", startDescription(o.teams, start).slice(1), 24)]
        : []),
      tilesPanel([
        { label: `${away.abbr} wins`, value: percent(result.wins[1], n), color: colors[1] },
        { label: `${home.abbr} wins`, value: percent(result.wins[0], n), color: colors[0] },
        { label: "Median margin", value: leader },
        { label: start ? "Average final" : "Average score", value: `${average(1)}-${average(0)}` },
      ]),
      barsPanel("Winning margin", marginBars(o.teams, result, colors), `${percent(close, n)} decided by 8 or fewer · ${percent(result.overtimeGames, n)} went to overtime`),
      tablePanel("Points scored", ["", away.abbr, home.abbr], POINT_BINS.map(([label, from, to]) => [label, percent(result.scores.filter((s) => s[1] >= from && s[1] <= to).length, n), percent(result.scores.filter((s) => s[0] >= from && s[0] <= to).length, n)]), [2.4, 1, 1]),
      ...(start ? [] : [tablePanel("Average team stats", ["", away.abbr, home.abbr], ["Total yards", "Rush att-yds", "Comp-att", "Pass yards", "Turnovers"].map((label) => [label, stat.get(label)!(result.average[1] as TeamStats), stat.get(label)!(result.average[0] as TeamStats)]), [2.4, 1, 1])]),
    ],
  };
}

// ---- one season

export function seasonCard(session: Session): CardSpec {
  if (session.league === "nfl") return nflSeasonCard(session);
  const { season, format } = session;
  const team = (id: string) => session.teams.get(id)!;
  const name = (id: string) => team(id).name;
  const winnerId = champion(season)!;
  const final = season.records.find((r) => r.stage === "cfp-final")!;
  const runnerUp = final.home === winnerId ? final.away : final.home;
  const seeds = new Map(fieldOf(season, format.playoff).seeds.map((t, i) => [t, i + 1]));
  const before = season.records.filter(beforePlayoff);
  const recordText = (id: string) => {
    const r = record(before, id);
    return `${r.wins}-${r.losses}`;
  };
  const conferenceName = new Map(season.alignment.conferences.map((c) => [c.id, c.name.replace("Conference", "").trim()]));
  const champions = [...conferenceChampions(season, format)].filter(([, id]) => id);
  const poll = season.polls.at(-1)!.slice(0, 10);
  const rest = season.polls.at(-1)!.slice(10, 25);
  const more = rest.map((id, i) => ({ team: team(id), text: `${i + 11}  ${name(id)} ${recordText(id)}` }));
  const finalists = heismanFinalists(season.records, season.polls.at(-1)!, 3);
  // the New Year's Six bowls the smaller formats play besides their semifinals, with the poll place of each team
  const ranks = new Map(season.polls.at(-1)!.slice(0, 25).map((id, i) => [id, i + 1]));
  const bowls = format.playoff.bowls ? season.records.filter((r) => r.stage === "bowls") : [];
  const bowlRows: Score[] = bowls.map((r) => {
    const [winner, loser] = r.winner === r.home ? [0, 1] : [1, 0];
    const side = (id: string, points: number) => `${ranks.has(id) ? `#${ranks.get(id)} ` : ""}${name(id)} ${points}`;
    return { head: r.label ?? "Bowl", text: `${side(r.winner, r.score[winner])}, ${side(r.winner === r.home ? r.away : r.home, r.score[loser])}`, color: teamColor(team(r.winner)) };
  });
  return {
    title: `${season.year} season`,
    subtitle: `${name(winnerId)} are the national champions · ${format.playoff.name}`,
    accent: teamColor(team(winnerId)),
    // every team drawn on the picture needs its logo loaded, not only the two in the header
    teams: [team(winnerId), team(runnerUp), ...new Set([...season.records.filter((r) => r.stage.startsWith("cfp-")).flatMap((r) => [r.home, r.away]), ...bowls.flatMap((r) => [r.home, r.away]), ...poll, ...champions.map(([, id]) => id), ...finalists.map((f) => f.team), ...rest])].map((t) => (typeof t === "string" ? team(t) : t)),
    footer: `Seed ${season.seed}`,
    panels: [
      bracketPanel(format.playoff, season.records, team, seeds),
      ...(bowlRows.length ? [scoringPanel("New Year's Six bowls", bowlRows, true, 0, 2)] : []),
      chipsPanel("Final poll", poll.map((id, i) => ({ team: team(id), text: `${i + 1}  ${name(id)} ${recordText(id)}` })), 2, 46, 36, true),
      chipsPanel(format.playoff.championships ? "Conference champions" : "Conference leaders", champions.map(([c, id]) => ({ team: team(id), text: name(id), sub: conferenceName.get(c) })), 2, 56, 40),
      ...(finalists.length
        ? [listPanel("Heisman finalists", finalists.map((f, i) => ({ team: team(f.team), head: `${i + 1}  ${shortName(f.player.name)}, ${f.player.position} · ${name(f.team)}`, sub: f.summary, right: `${Math.round(100 * f.share)}%` })))]
        : []),
      // taller pictures have room for more
      ...(leaderRows(session).length ? [tablePanel("Season leaders", ["", "Leader", "Total"], leaderRows(session), [1.5, 2.6, 1.3])] : []),
      scoringPanel("Season highlights", highlights(session)),
      moreFlex("Final poll, 11-25", more, 3, 46, 34),
    ],
  };
}

/** The NFL season: the bracket, each conference's seeds, the leaders and a few notable games. */
function nflSeasonCard(session: Session): CardSpec {
  const { season, format } = session;
  const team = (id: string) => session.teams.get(id)!;
  const winnerId = champion(season)!;
  const final = season.records.find((r) => r.stage === "nfl-super-bowl")!;
  const runnerUp = final.home === winnerId ? final.away : final.home;
  const field = nflField(season, format, format.playoff).seeds;
  const perConference = field.length / 2;
  const seeds = new Map(field.map((t, i) => [t, (i % perConference) + 1]));
  const regular = season.records.filter(beforePlayoff);
  // each conference's divisions side by side, best team first
  const divisions = season.alignment.conferences.map((c) => columnsPanel(`${c.name} standings`, Object.keys(c.divisions!).map((d) => [
    d,
    ...divisionOrder(regular, c, d, season.seed).map((id) => `${team(id).abbr}  ${recordText(record(regular, id))}`),
  ]), 24));
  return {
    title: `${season.year} season`,
    subtitle: `${team(winnerId).name} win the Super Bowl · ${format.playoff.name}`,
    accent: teamColor(team(winnerId)),
    teams: [team(winnerId), team(runnerUp), ...new Set([...field, ...season.records.filter((r) => r.stage.startsWith("nfl-")).flatMap((r) => [r.home, r.away])])].map((t) => (typeof t === "string" ? team(t) : t)),
    footer: `Seed ${season.seed}`,
    panels: [
      bracketPanel(format.playoff, season.records, team, seeds),
      ...divisions,
      ...(leaderRows(session).length ? [tablePanel("Season leaders", ["", "Leader", "Total"], leaderRows(session), [1.5, 2.6, 1.3])] : []),
      scoringPanel("Season highlights", nflHighlights(session)),
    ],
  };
}

/** The best record, the highest-scoring game and the biggest blowout of the regular season. */
function nflHighlights(session: Session): Score[] {
  const { season } = session;
  const team = (id: string) => session.teams.get(id)!;
  const games = season.records.filter(beforePlayoff);
  const stage = (r: GameRecord) => session.stages[r.round].name;
  const score = (r: GameRecord) => `${team(r.home).name} ${r.score[0]}, ${team(r.away).name} ${r.score[1]}`;
  const out: Score[] = [];
  const ids = [...session.teams.keys()].filter((id) => session.conferenceOf.has(id));
  const best = ids.reduce((a, b) => (record(games, b).wins > record(games, a).wins ? b : a));
  out.push({ head: "Best record", text: `${team(best).name} (${recordText(record(games, best))})`, color: teamColor(team(best)) });
  const most = (value: (r: GameRecord) => number) => games.reduce((a, r) => (value(r) > value(a) ? r : a));
  const shootout = most((r) => r.score[0] + r.score[1]);
  out.push({ head: `Highest-scoring game · ${stage(shootout)}`, text: score(shootout), color: teamColor(team(shootout.winner || shootout.home)) });
  const blowout = most((r) => Math.abs(r.score[0] - r.score[1]));
  out.push({ head: `Biggest blowout · ${stage(blowout)}`, text: score(blowout), color: teamColor(team(blowout.winner || blowout.home)) });
  return out;
}

/** The leading players and teams of the season, one line each. */
function leaderRows(session: Session): string[][] {
  const { season } = session;
  const players = playerTotals(season.records);
  const fbs = [...session.conferenceOf.keys(), ...season.alignment.independents];
  const totals = teamTotals(season.records);
  const team = (id: string) => session.teams.get(id)!;
  const player = (id: string, unit: string): string[] => {
    const category = PLAYER_CATEGORIES.find((c) => c.id === id)!;
    const best = leaders(players, category, undefined, 1)[0];
    return best ? [category.label.replace(/ yards$/, ""), `${shortName(best.name)} (${team(best.team!).abbr})`, `${category.value(best).toLocaleString("en-US")} ${unit}`.trim()] : [];
  };
  const squad = (id: string, label: string): string[] => {
    const category = CATEGORIES.find((c) => c.id === id)!;
    const best = rankTeams(totals, category, fbs)[0];
    return best ? [label, team(best.team).name, `${best.value.toFixed(1)} ppg`] : [];
  };
  return [player("passYards", "yds"), player("rushYards", "yds"), player("receivingYards", "yds"), player("sacks", "sacks"), squad("scoringOffense", "Best offense"), squad("scoringDefense", "Best defense")].filter((r) => r.length);
}

/** Notable games and teams of the season: the biggest upset, the highest-scoring game and the unbeaten teams. */
function highlights(session: Session): Score[] {
  const { season } = session;
  const team = (id: string) => session.teams.get(id)!;
  const games = season.records.filter((r) => beforePlayoff(r) && !r.home.startsWith("fcs-") && !r.away.startsWith("fcs-"));
  const stage = (r: GameRecord) => session.stages[r.round].name;
  const score = (r: GameRecord) => `${team(r.home).name} ${r.score[0]}, ${team(r.away).name} ${r.score[1]}`;
  const out: Score[] = [];

  // an upset: a team beating a ranked team that was ranked far above it (unranked counts as 40th)
  const gap = (r: GameRecord) => {
    const ranks = ranksBefore(session, r.round);
    const loser = r.winner === r.home ? r.away : r.home;
    const [a, b] = [ranks.get(r.winner) ?? 40, ranks.get(loser) ?? 99];
    return b <= 25 ? a - b : 0;
  };
  const upset = games.reduce<GameRecord | undefined>((best, r) => (gap(r) > (best ? gap(best) : 0) ? r : best), undefined);
  if (upset) {
    const ranks = ranksBefore(session, upset.round);
    const loser = upset.winner === upset.home ? upset.away : upset.home;
    const place = (id: string) => (ranks.get(id) && ranks.get(id)! <= 25 ? `#${ranks.get(id)} ` : "");
    out.push({ head: `Biggest upset · ${stage(upset)}`, text: `${place(upset.winner)}${team(upset.winner).name} beat #${ranks.get(loser)} ${team(loser).name}, ${score(upset)}`, color: teamColor(team(upset.winner)) });
  }
  const shootout = games.reduce<GameRecord | undefined>((best, r) => (!best || r.score[0] + r.score[1] > best.score[0] + best.score[1] ? r : best), undefined);
  if (shootout) out.push({ head: `Highest-scoring game · ${stage(shootout)}`, text: score(shootout), color: teamColor(team(shootout.winner)) });
  const fbs = new Set([...session.conferenceOf.keys(), ...season.alignment.independents]);
  const unbeaten = [...fbs].filter((id) => {
    const r = record(games, id);
    return r.losses === 0 && r.wins >= 10;
  });
  if (unbeaten.length) out.push({ head: "Unbeaten before the playoff", text: unbeaten.map((id) => `${team(id).name} (${record(games, id).wins}-0)`).join(", "), color: teamColor(team(unbeaten[0])) });
  return out;
}

// ---- many seasons

export function manySeasonsCard(a: Aggregate, o: { teams: Map<string, Team>; year: number; format: string; seed: string; league?: LeagueId }): CardSpec {
  const n = a.seasons;
  const team = (id: string) => o.teams.get(id)!;
  const order = Object.keys(a.playoff).sort((x, y) => (a.champion[y] ?? 0) - (a.champion[x] ?? 0) || (a.finalist[y] ?? 0) - (a.finalist[x] ?? 0) || (a.playoff[y] ?? 0) - (a.playoff[x] ?? 0));
  const top = order.slice(0, 8);
  const most = Math.max(...top.map((t) => a.champion[t] ?? 0), 1);
  const nfl = o.league === "nfl";
  const polled = Object.entries(a.top25).sort((x, y) => y[1].seasons - x[1].seasons || x[1].places / x[1].seasons - y[1].places / y[1].seasons).slice(0, 10);
  const conferenceTitles = Object.entries(a.conferenceChampion).sort((x, y) => y[1] - x[1]).slice(0, 6);
  const leader = team(top[0]);
  return {
    title: `${o.year} × ${n.toLocaleString()} seasons`,
    subtitle: `${leader.name} win the ${nfl ? "Super Bowl" : "title"} most often (${percent(a.champion[top[0]] ?? 0, n)})${nfl ? "" : ` · ${o.format}`}`,
    accent: teamColor(leader),
    teams: [leader, team(top[1] ?? top[0])],
    footer: `Seed ${o.seed}`,
    panels: [
      barsPanel(nfl ? "Super Bowl" : "National championship", top.map((t) => ({ label: team(t).name, fill: (a.champion[t] ?? 0) / most, value: percent(a.champion[t] ?? 0, n), color: teamColor(team(t)) })), "Share of seasons each team won the title"),
      nfl
        ? tablePanel("Playoff and Super Bowl", ["", "Playoff", "Final", "Champion"], top.map((t) => [team(t).name, percent(a.playoff[t] ?? 0, n), percent((a.champion[t] ?? 0) + (a.finalist[t] ?? 0), n), percent(a.champion[t] ?? 0, n)]), [2.6, 1, 1, 1])
        : tablePanel("Playoff and final poll", ["", "Playoff", "Final", "Top 25", "Top 10", "Avg. place"], polled.map(([t, l]) => [team(t).name, percent(a.playoff[t] ?? 0, n), percent((a.champion[t] ?? 0) + (a.finalist[t] ?? 0), n), percent(l.seasons, n), percent(l.top10, n), (l.places / l.seasons).toFixed(1)]), [2.6, 1, 1, 1, 1, 1.2]),
      barsPanel(nfl ? "Most conference titles" : "Most conference titles", conferenceTitles.map(([t, count]) => ({ label: team(t).name, fill: count / conferenceTitles[0][1], value: percent(count, n), color: teamColor(team(t)) })), "Share of seasons each team won its conference"),
    ],
  };
}
