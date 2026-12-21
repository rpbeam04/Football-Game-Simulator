/** Kickoffs, punts, field goals and extra points. */
import { adjust, clamp, quantile } from "./math.js";
import { chance, random } from "./rng.js";
/** Where the receiving team starts (yards to goal), or a return touchdown. */
export function kickoff(rng, config) {
    const { league } = config;
    if (chance(rng, league.rates.kickoffReturnTouchdown))
        return { touchdown: true, yardsToGoal: 0 };
    const start = Math.round(quantile(league.yards.kickoffStart, random(rng)));
    return { touchdown: false, yardsToGoal: clamp(start, 1, 99) };
}
/** `yardsToGoal` in the result is from the receiving team's point of view. */
export function punt(rng, config, yardsToGoal, punting) {
    const { league } = config;
    const net = Math.round(quantile(league.yards.puntNet, random(rng)) + league.scale.punting * punting);
    if (chance(rng, league.rates.puntReturnTouchdown))
        return { touchdown: true, touchback: false, net, yardsToGoal: 0 };
    if (net >= yardsToGoal)
        return { touchdown: false, touchback: true, net: yardsToGoal, yardsToGoal: 80 };
    return { touchdown: false, touchback: false, net, yardsToGoal: clamp(100 - (yardsToGoal - net), 1, 99) };
}
/** Length of a field goal tried from this spot: add the end zone and the snap. */
export function fieldGoalDistance(yardsToGoal) {
    return yardsToGoal + 17;
}
/** The distance as this team's kicker feels it: a longer range makes every kick play shorter. */
function feltDistance(config, yardsToGoal, specialTeams) {
    return fieldGoalDistance(yardsToGoal) - config.league.scale.range * specialTeams.range;
}
/** A league curve of log-odds against distance. */
function byDistance([intercept, perYard], distance) {
    return 1 / (1 + Math.exp(-(intercept + perYard * distance)));
}
export function inFieldGoalRange(config, yardsToGoal, specialTeams) {
    return feltDistance(config, yardsToGoal, specialTeams) <= config.league.kicking.longest;
}
/** On a fourth down the team will not go for: does it kick rather than punt? */
export function triesFieldGoal(rng, config, yardsToGoal, specialTeams, shift = 0) {
    const distance = feltDistance(config, yardsToGoal, specialTeams);
    return distance <= config.league.kicking.longest && chance(rng, adjust(byDistance(config.league.kicking.attempt, distance), shift));
}
export function fieldGoalIsGood(rng, config, yardsToGoal, specialTeams) {
    const base = byDistance(config.league.kicking.make, feltDistance(config, yardsToGoal, specialTeams));
    return chance(rng, adjust(base, config.league.scale.kicking * specialTeams.kicking));
}
export function extraPointIsGood(rng, config, kicking) {
    return chance(rng, adjust(config.league.rates.extraPoint, config.league.scale.kicking * kicking));
}
