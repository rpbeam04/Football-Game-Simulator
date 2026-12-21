/**
 * NFL standings: the division order, then the playoff seeds of a conference. Teams level on record are separated by the
 * league's tiebreaker lists, one step at a time; whenever a step puts some of them ahead of the rest, the rest start
 * again from the first step (the rule for three or more tied clubs). Steps the data cannot answer are left out:
 * the combined-ranking steps (points scored and allowed against the league), net touchdowns and the strength-of-schedule
 * ties further down; a seeded coin flip ends every list.
 */
import { createRng, random } from "../engine/rng.js";
/** Every team's games, from its own side. */
function gamesByTeam(records) {
    const games = new Map();
    const add = (team, game) => games.set(team, [...(games.get(team) ?? []), game]);
    for (const r of records) {
        const tie = r.score[0] === r.score[1];
        add(r.home, { opponent: r.away, result: tie ? 0.5 : r.winner === r.home ? 1 : 0, margin: r.score[0] - r.score[1], conference: r.conference });
        add(r.away, { opponent: r.home, result: tie ? 0.5 : r.winner === r.away ? 1 : 0, margin: r.score[1] - r.score[0], conference: r.conference });
    }
    return games;
}
const share = (games) => (games.length ? games.reduce((s, g) => s + g.result, 0) / games.length : 0);
export const nflStandings = (records, conference, seed) => {
    const games = gamesByTeam(records);
    const of = (team) => games.get(team) ?? [];
    const pct = (team) => share(of(team));
    const rng = createRng(`${seed}:${conference.id}`);
    const coin = new Map(conference.teams.map((t) => [t, random(rng)]));
    const divisions = Object.values(conference.divisions ?? { all: conference.teams });
    const divisionOf = (team) => divisions.find((d) => d.includes(team)) ?? [];
    const against = (team, others) => of(team).filter((g) => others.includes(g.opponent));
    const headToHead = (team, group) => {
        const counts = group.map((t) => against(t, group.filter((o) => o !== t)).length);
        // only when every team played every other equally often (the sweep rule would need more than the records show)
        return counts[0] > 0 && counts.every((c) => c === counts[0]) ? share(against(team, group.filter((o) => o !== team))) : null;
    };
    const inDivision = (team) => share(of(team).filter((g) => divisionOf(team).includes(g.opponent)));
    const inConference = (team) => share(of(team).filter((g) => g.conference));
    const common = (team, group) => {
        const opponents = group.map((t) => new Set(of(t).map((g) => g.opponent)));
        const shared = [...opponents[0]].filter((o) => opponents.every((s) => s.has(o)) && !group.includes(o));
        const played = (t) => of(t).filter((g) => shared.includes(g.opponent));
        return group.every((t) => played(t).length >= 4) ? share(played(team)) : null;
    };
    const strengthOfVictory = (team) => {
        const beaten = of(team).filter((g) => g.result === 1).map((g) => pct(g.opponent));
        return beaten.length ? beaten.reduce((s, x) => s + x, 0) / beaten.length : 0;
    };
    const strengthOfSchedule = (team) => {
        const opponents = of(team).map((g) => pct(g.opponent));
        return opponents.length ? opponents.reduce((s, x) => s + x, 0) / opponents.length : 0;
    };
    const conferenceNet = (team) => of(team).filter((g) => g.conference).reduce((s, g) => s + g.margin, 0);
    const allNet = (team) => of(team).reduce((s, g) => s + g.margin, 0);
    const lists = {
        division: [headToHead, inDivision, common, inConference, strengthOfVictory, strengthOfSchedule, conferenceNet, allNet],
        wild: [headToHead, inConference, common, strengthOfVictory, strengthOfSchedule, conferenceNet, allNet],
    };
    /** Teams level on record, best first. For the wild card, two teams of one division are first ranked by the division list. */
    function rank(group, kind) {
        if (group.length < 2)
            return group;
        if (kind === "wild" && divisions.some((d) => group.filter((t) => d.includes(t)).length > 1)) {
            const rest = [...group];
            const out = [];
            while (rest.length) {
                // a division's best remaining team stands for it until it has been placed
                const candidates = divisions.flatMap((d) => {
                    const members = rest.filter((t) => d.includes(t));
                    return members.length ? [rank(members, "division")[0]] : [];
                });
                const first = rank(candidates, "wild")[0];
                out.push(first);
                rest.splice(rest.indexOf(first), 1);
            }
            return out;
        }
        for (const step of lists[kind]) {
            const values = group.map((t) => step(t, group));
            if (values.includes(null))
                continue;
            const best = Math.max(...values);
            const top = group.filter((_, i) => values[i] === best);
            if (top.length === group.length)
                continue;
            return [...rank(top, kind), ...rank(group.filter((t) => !top.includes(t)), kind)];
        }
        return [...group].sort((a, b) => coin.get(a) - coin.get(b));
    }
    /** Best record first; teams with the same record go through the tiebreaker list. */
    function order(teams, kind) {
        const sorted = [...teams].sort((a, b) => pct(b) - pct(a));
        const out = [];
        for (let start = 0; start < sorted.length;) {
            let end = start + 1;
            while (end < sorted.length && pct(sorted[end]) === pct(sorted[start]))
                end++;
            out.push(...rank(sorted.slice(start, end), kind));
            start = end;
        }
        return out;
    }
    const winners = divisions.map((d) => order(d, "division")[0]);
    const seeded = order(winners, "wild");
    return [...seeded, ...order(conference.teams.filter((t) => !winners.includes(t)), "wild")];
};
/** The order inside one division, from the whole conference's records (used to list a division's table). */
export function divisionOrder(records, conference, division, seed) {
    const full = nflStandings(records, conference, seed);
    const members = conference.divisions[division];
    return members.slice().sort((a, b) => full.indexOf(a) - full.indexOf(b));
}
