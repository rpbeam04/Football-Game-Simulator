import { formatClock } from "./describe.js";
/** `decimals` is for averages over many games. */
export function statLines(decimals = 0) {
    const n = (value) => value.toFixed(decimals);
    // rates keep a decimal even for a single game; sacks count in yards per play only
    const per = (yards, count) => (count ? yards / count : 0).toFixed(1);
    const total = (s) => s.rushYards + s.passYards - s.sackYards;
    return [
        ["Points", (s) => n(s.points)],
        ["First downs", (s) => n(s.firstDowns)],
        ["Total yards", (s) => n(total(s))],
        ["Plays", (s) => n(s.plays)],
        ["Yards per play", (s) => per(total(s), s.plays)],
        ["Rush att-yds", (s) => `${n(s.rushAttempts)}-${n(s.rushYards)}`],
        ["Yards per carry", (s) => per(s.rushYards, s.rushAttempts)],
        ["Comp-att", (s) => `${n(s.completions)}-${n(s.passAttempts)}`],
        ["Pass yards", (s) => n(s.passYards)],
        ["Yards per attempt", (s) => per(s.passYards, s.passAttempts)],
        ["Sacks allowed", (s) => n(s.sacks)],
        ["Turnovers", (s) => n(s.turnovers)],
        ["3rd down", (s) => `${n(s.thirdDownConversions)}-${n(s.thirdDowns)}`],
        ["4th down", (s) => `${n(s.fourthDownConversions)}-${n(s.fourthDowns)}`],
        ["Penalties-yards", (s) => `${n(s.penalties)}-${n(s.penaltyYards)}`],
        ["Punts", (s) => n(s.punts)],
        ["Field goals", (s) => `${n(s.fieldGoalsMade)}-${n(s.fieldGoalsAttempted)}`],
        ["Avg. field position", (s) => (s.drives ? `Own ${(s.startYards / s.drives).toFixed(1)}` : "-")],
        ["Possession", (s) => formatClock(Math.round(s.possessionSeconds))],
    ];
}
/** Plays that changed the score, plus every try (so misses show). */
export function scoringPlays(events) {
    let total = 0;
    return events.filter((e) => {
        const next = e.score[0] + e.score[1];
        const changed = next !== total;
        total = next;
        return changed || e.type === "extraPoint" || e.type === "twoPoint";
    });
}
