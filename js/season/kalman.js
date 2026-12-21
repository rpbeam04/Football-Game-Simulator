/**
 * Team strength as a belief that a Kalman filter updates after each stage. A belief is a mean
 * (points against the average FBS team on a neutral field) and a variance (how unsure that is).
 * Teams start from a fitted prior (scripts/fit_strength.py): the variance is small for steady,
 * returning, well-coached programs and large for new coaches and thin rosters. Each game moves
 * both teams' beliefs by how far the margin missed the expectation, scaled by how unsure the
 * team is compared with its opponent. The filter only watches games; it never changes how they
 * are played. Pure, and swappable like the other season parts.
 */
import { random } from "../engine/rng.js";
/** The filter's settings out of a parsed data/kalman.json. */
export function kalmanParams(file) {
    const { gameNoise, cap, drift, homeEdge, fcsLevel, fcsVariance, pointsPerShift, drawScale } = file;
    return { gameNoise, cap, drift, homeEdge, fcsLevel, fcsVariance, minVariance: 1, pointsPerShift, drawScale };
}
export const startBeliefs = (priors) => Object.fromEntries(Object.entries(priors).map(([team, [mu, sigma]]) => [team, { mu, variance: sigma * sigma }]));
/** Standard normal draw (Box-Muller) from the seeded generator. */
export function gaussian(rng) {
    return Math.sqrt(-2 * Math.log(1 - random(rng))) * Math.cos(2 * Math.PI * random(rng));
}
/** Beliefs after a stage's games. Every game is judged against the beliefs from before the stage. */
export function updateBeliefs(beliefs, games, p) {
    const moves = {};
    const fcs = { mu: p.fcsLevel, variance: p.fcsVariance };
    for (const game of games) {
        const home = beliefs[game.home];
        const away = beliefs[game.away];
        if (!home && !away)
            continue;
        const [h, a] = [home ?? fcs, away ?? fcs];
        const innovation = game.score[0] - game.score[1] - (h.mu - a.mu + (game.neutral ? 0 : p.homeEdge));
        const step = Math.max(-p.cap, Math.min(p.cap, innovation));
        const total = h.variance + a.variance + p.gameNoise;
        for (const [team, belief, sign] of [[game.home, home, 1], [game.away, away, -1]]) {
            if (!belief)
                continue;
            const gain = belief.variance / total;
            const move = (moves[team] ??= { mu: 0, variance: 0 });
            move.mu += sign * gain * step;
            move.variance += gain * belief.variance;
        }
    }
    return Object.fromEntries(Object.entries(beliefs).map(([team, b]) => {
        const move = moves[team] ?? { mu: 0, variance: 0 };
        return [team, { mu: b.mu + move.mu, variance: Math.max(b.variance - move.variance, p.minVariance) + p.drift }];
    }));
}
/** Teams from strongest to weakest belief. */
export const powerOrder = (beliefs) => Object.keys(beliefs).sort((a, b) => beliefs[b].mu - beliefs[a].mu);
/** Hidden true strength in points: the prior mean's miss, drawn once per team for the season. */
export function drawShifts(priors, rng, p) {
    return Object.fromEntries(Object.keys(priors).sort().map((team) => [team, gaussian(rng) * priors[team][1] * p.drawScale]));
}
