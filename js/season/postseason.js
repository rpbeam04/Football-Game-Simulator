/** The conference championship stage, and the playoff formats: how the field is chosen and how the bracket is played. */
import { pickBowls, quarterfinalBowls, semifinalBowls, bowlWeek } from "./bowls.js";
import { championshipTeams } from "./standings.js";
import { isRegular } from "./summary.js";
export const regularRecords = (records) => records.filter(isRegular);
export const conferenceChampionships = {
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
const playedChampions = (season) => season.records.filter((r) => r.stage === "championships").map((r) => r.winner);
/** Before the championship games: whoever leads each conference that has one. */
export function projectedChampions(season, format) {
    const played = regularRecords(season.records);
    return season.alignment.conferences.flatMap((conference) => championshipTeams(conference, format.standings(played, conference, season.seed)).slice(0, 1));
}
/**
 * Seeds the 12-team field from the latest poll, the one made after the conference
 * championships: the five highest-ranked conference champions get in, the
 * highest-ranked others fill the rest, and everyone is seeded by ranking.
 */
export function playoffField(season, size = 12, automatic = 5, champions = playedChampions(season)) {
    const ranked = season.polls.at(-1);
    const byRank = (a, b) => ranked.indexOf(a) - ranked.indexOf(b);
    const auto = [...champions].sort(byRank).slice(0, automatic);
    const atLarge = ranked.filter((t) => !auto.includes(t)).slice(0, size - auto.length);
    return { seeds: [...auto, ...atLarge].sort(byRank), champions };
}
/** Who stands in a slot given the field and the winners so far: undefined until the earlier games have been played. */
export function slotTeam(slot, seeds, winnerOf) {
    if ("seed" in slot)
        return seeds[slot.seed - 1];
    if ("winner" in slot)
        return winnerOf(slot.winner);
    const winners = slot.among.map(winnerOf);
    if (winners.some((w) => !w))
        return undefined;
    return winners.sort((a, b) => seeds.indexOf(a) - seeds.indexOf(b))[slot.rank - 1];
}
const ROUND = {
    first: { id: "cfp-first-round", name: "Playoff first round" },
    sixteen: { id: "cfp-round-of-16", name: "Playoff round of 16" },
    quarters: { id: "cfp-quarterfinals", name: "Playoff quarterfinals" },
    semis: { id: "cfp-semifinals", name: "Playoff semifinals" },
    final: { id: "cfp-final", name: "National championship" },
};
const seed = (n) => ({ seed: n });
const winner = (id) => ({ winner: id });
const quarterId = (n) => `cfp-quarter-${n}`;
const semiId = (n) => `cfp-semi-${n}`;
const firstId = (high, low) => `cfp-first-${high}v${low}`;
/** The quarterfinals (numbered by the top seed's side), then the semifinals and the final: seed 1's side meets seed 4's, 2's meets 3's. */
function lateRounds(quarters, semiBowls) {
    const semis = [[1, 4], [2, 3]].map(([x, y], i) => ({
        id: semiId(i + 1), stage: ROUND.semis.id, tag: `Semifinal ${i + 1}`, label: semiBowls[i], a: winner(quarterId(x)), b: winner(quarterId(y)), neutral: true,
    }));
    return [...quarters, ...semis, finalGame(winner(semiId(1)), winner(semiId(2)), "National Championship")];
}
const finalGame = (a, b, label) => ({ id: "cfp-final", stage: ROUND.final.id, tag: "Final", label, a, b, neutral: true });
/** The bracket of each format. Seeds are the ranking order of the field. */
export function postseasonFormat(key, year = 2026) {
    const [semiBowls, quarterBowls] = [semifinalBowls(year), quarterfinalBowls(year)];
    switch (key) {
        case "bcs":
            return {
                key, name: "BCS (2 teams)", size: 2, automatic: 0, championships: true,
                description: "The two highest-ranked teams after the conference championships play for the title (the BCS era, 1998-2013).",
                rounds: [ROUND.final],
                bowls: { before: ROUND.final.id, rules: "bcs", names: bowlWeek("bcs", year) },
                matches: [finalGame(seed(1), seed(2), "BCS National Championship")],
            };
        case "cfp4":
            return {
                key, name: "4-team playoff", size: 4, automatic: 0, championships: true,
                description: "The four highest-ranked teams after the conference championships: 1 plays 4 and 2 plays 3 (2014-2023).",
                rounds: [ROUND.semis, ROUND.final],
                bowls: { before: ROUND.semis.id, rules: "cfp", names: bowlWeek("cfp", year) },
                matches: [
                    { id: semiId(1), stage: ROUND.semis.id, tag: "Semifinal 1", label: semiBowls[0], a: seed(1), b: seed(4), neutral: true },
                    { id: semiId(2), stage: ROUND.semis.id, tag: "Semifinal 2", label: semiBowls[1], a: seed(2), b: seed(3), neutral: true },
                    finalGame(winner(semiId(1)), winner(semiId(2)), "National Championship"),
                ],
            };
        case "cfp8": {
            const pairs = [[1, 8], [2, 7], [3, 6], [4, 5]];
            return {
                key, name: "8-team playoff (5 automatic bids)", size: 8, automatic: 5, championships: true,
                description: "The five highest-ranked conference champions and the three highest-ranked other teams, seeded by the poll. Quarterfinals are played at the higher seed's campus.",
                rounds: [ROUND.quarters, ROUND.semis, ROUND.final],
                bowls: { before: ROUND.semis.id, rules: "cfp", names: bowlWeek("cfp", year) },
                matches: lateRounds(pairs.map(([x, y], i) => ({
                    id: quarterId(i + 1), stage: ROUND.quarters.id, tag: `${x}/${y}`, label: "Playoff Quarterfinal", a: seed(x), b: seed(y), neutral: false,
                })), semiBowls),
            };
        }
        case "cfp12": {
            const byTop = new Map([[1, [8, 9]], [2, [7, 10]], [3, [6, 11]], [4, [5, 12]]]); // who each bye seed meets
            return {
                key, name: "12-team playoff", size: 12, automatic: 5, championships: true,
                description: "The five highest-ranked conference champions and the seven highest-ranked other teams, seeded by the poll. Seeds 1-4 get byes; the first round is at the higher seed's campus.",
                rounds: [ROUND.first, ROUND.quarters, ROUND.semis, ROUND.final],
                matches: [
                    ...[[5, 12], [6, 11], [7, 10], [8, 9]].map(([hi, lo]) => ({
                        id: firstId(hi, lo), stage: ROUND.first.id, tag: `${hi}/${lo}`, label: "Playoff First Round", a: seed(hi), b: seed(lo), neutral: false,
                    })),
                    ...lateRounds([1, 2, 3, 4].map((top) => {
                        const [hi, lo] = byTop.get(top);
                        return { id: quarterId(top), stage: ROUND.quarters.id, tag: `Quarterfinal ${top}`, label: quarterBowls[top - 1], a: seed(top), b: winner(firstId(hi, lo)), neutral: true };
                    }), semiBowls),
                ],
            };
        }
        case "cfp24": {
            const first = Array.from({ length: 8 }, (_, i) => [9 + i, 24 - i]); // 9v24 ... 16v17
            const sixteenId = (top) => `cfp-sixteen-${top}`;
            const quarters = [[1, 8], [4, 5], [2, 7], [3, 6]]; // the round-of-16 winners each quarterfinal pairs
            return {
                key, name: "24-team playoff (no conference championship games)", size: 24, automatic: 0, championships: false,
                description: "The 24 highest-ranked teams after the regular season, seeded by the poll; there are no conference championship games. Seeds 1-8 get byes. The first two rounds are at the higher seed's campus.",
                rounds: [ROUND.first, ROUND.sixteen, ROUND.quarters, ROUND.semis, ROUND.final],
                matches: [
                    ...first.map(([hi, lo]) => ({
                        id: firstId(hi, lo), stage: ROUND.first.id, tag: `${hi}/${lo}`, label: "Playoff First Round", a: seed(hi), b: seed(lo), neutral: false,
                    })),
                    ...Array.from({ length: 8 }, (_, i) => i + 1).map((top) => ({
                        id: sixteenId(top), stage: ROUND.sixteen.id, tag: `Round of 16, seed ${top}`, label: "Playoff Round of 16", a: seed(top), b: winner(firstId(17 - top, 16 + top)), neutral: false,
                    })),
                    ...quarters.map(([x, y], i) => ({
                        id: quarterId(i + 1), stage: ROUND.quarters.id, tag: `Quarterfinal ${i + 1}`, label: quarterBowls[i], a: winner(sixteenId(x)), b: winner(sixteenId(y)), neutral: true,
                    })),
                    ...[[1, 2], [3, 4]].map(([x, y], i) => ({
                        id: semiId(i + 1), stage: ROUND.semis.id, tag: `Semifinal ${i + 1}`, label: semiBowls[i], a: winner(quarterId(x)), b: winner(quarterId(y)), neutral: true,
                    })),
                    finalGame(winner(semiId(1)), winner(semiId(2)), "National Championship"),
                ],
            };
        }
    }
}
export const POSTSEASONS = ["bcs", "cfp4", "cfp8", "cfp12", "cfp24"].map((key) => [key, postseasonFormat(key).name]);
/** The field of a postseason, from the latest poll; champions only matter to formats with automatic bids. */
export const fieldOf = (season, spec, champions) => playoffField(season, spec.size, spec.automatic, spec.automatic ? champions ?? playedChampions(season) : []);
/** The stages that play a postseason's bracket, one per round. The first round of a campus format is at the higher seed. */
export function playoffStages(spec) {
    const matchWinner = (season, id) => season.records.find((r) => r.id === id).winner;
    const team = (season, slot, seeds) => slotTeam(slot, seeds, (id) => matchWinner(season, id));
    return spec.rounds.map((round) => ({
        id: round.id,
        name: round.name,
        poll: false,
        games: (season) => {
            const seeds = fieldOf(season, spec).seeds;
            return spec.matches.filter((m) => m.stage === round.id).map((m) => {
                const [a, b] = [team(season, m.a, seeds), team(season, m.b, seeds)];
                const [home, away] = seeds.indexOf(a) < seeds.indexOf(b) ? [a, b] : [b, a];
                return { id: m.id, stage: round.id, home, away, neutral: m.neutral, conference: false, label: m.label };
            });
        },
    }));
}
/** Every conference's champion by conference id: the winner of its title game, or its leader when it has none. */
export function conferenceChampions(season, format) {
    const played = regularRecords(season.records);
    const titleWinners = new Map(season.records.filter((r) => r.stage === "championships").map((r) => [r.id, r.winner]));
    return new Map(season.alignment.conferences.map((c) => [c.id, titleWinners.get(`championship-${c.id}`) ?? format.standings(played, c, season.seed)[0]]));
}
/** The week of New Year's Six bowls that do not host playoff games. Teams in the bracket or the title game are not available. */
function bowlStage(spec) {
    const { rules, names } = spec.bowls;
    return {
        id: "bowls",
        name: "New Year's Six bowls",
        poll: false,
        games(season, format) {
            const conferenceOf = new Map(season.alignment.conferences.flatMap((c) => c.teams.map((t) => [t, c.id])));
            const picks = pickBowls(rules, names, season.polls.at(-1), conferenceChampions(season, format), fieldOf(season, spec).seeds, (t) => conferenceOf.get(t) ?? "independent");
            return picks.map(({ bowl, teams: [home, away] }) => ({
                id: `bowl-${bowl.toLowerCase().replace(/\W+/g, "-")}`, stage: "bowls", home, away, neutral: true, conference: false, label: bowl,
            }));
        },
    };
}
/** All the stages after the regular season for a postseason: the championship games (if played), the bowl week (if any) and the bracket. */
export function postseasonStages(spec) {
    const rounds = playoffStages(spec);
    const at = rounds.findIndex((s) => s.id === spec.bowls?.before);
    return [...(spec.championships ? [conferenceChampionships] : []), ...(spec.bowls ? [...rounds.slice(0, at), bowlStage(spec), ...rounds.slice(at)] : rounds)];
}
