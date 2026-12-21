/**
 * Power ratings: each team's expected margin against an average team on a
 * neutral field, found by simulating that game many times.
 */
import { simulateGame } from "./game.js";
import { SKILLS } from "./types.js";
/** A team with the mean of every tendency and rating in the list. */
export function averageTeam(teams) {
    const mean = (value) => teams.reduce((sum, t) => sum + value(t), 0) / teams.length;
    const skills = (side) => Object.fromEntries(SKILLS.map((s) => [s, mean((t) => t[side][s])]));
    return {
        id: "average",
        name: "Average team",
        abbr: "AVG",
        conference: "",
        color: "#666666",
        altColor: "#ffffff",
        tendencies: {
            passRate: mean((t) => t.tendencies.passRate),
            pace: mean((t) => t.tendencies.pace),
            aggression: mean((t) => t.tendencies.aggression),
        },
        offense: skills("offense"),
        defense: skills("defense"),
        specialTeams: {
            kicking: mean((t) => t.specialTeams.kicking),
            range: mean((t) => t.specialTeams.range),
            punting: mean((t) => t.specialTeams.punting),
        },
        discipline: { offense: mean((t) => t.discipline.offense), defense: mean((t) => t.discipline.defense) },
        homeField: 1,
    };
}
/** Best first. Every team gets the same seeds, so luck matters less to the order. */
export function powerRatings(teams, config, games) {
    const average = averageTeam(teams);
    return teams
        .map((team) => {
        let total = 0;
        for (let i = 0; i < games; i++) {
            const [own, other] = simulateGame(team, average, config, { seed: `power:${i}`, neutralSite: true }).game.score;
            total += own - other;
        }
        return { id: team.id, margin: total / games };
    })
        .sort((a, b) => b.margin - a.margin);
}
