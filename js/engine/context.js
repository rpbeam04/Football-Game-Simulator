import { SKILLS } from "./types.js";
function bucket(value, bounds) {
    const found = bounds.findIndex((upper) => value <= upper);
    return found < 0 ? bounds.length - 1 : found;
}
/** Log-odds to add to each question for this snap. Nothing is added when no context data is loaded. */
export function contextShifts(context, down, distance, yardsToGoal) {
    const shifts = {};
    for (const skill of SKILLS)
        shifts[skill] = 0;
    if (!context)
        return shifts;
    const cell = (Math.min(down, 4) - 1) * context.distances.length + bucket(distance, context.distances);
    const zone = bucket(yardsToGoal, context.zones);
    for (const skill of SKILLS) {
        const effect = context.shift[skill];
        if (effect)
            shifts[skill] = effect.base + effect.cell[cell] + effect.zone[zone];
    }
    // near the goal line the gains are capped by the end zone, so one extra shift per spot keeps the scoring rate right
    const rush = context.goal.rush[yardsToGoal - 1];
    if (rush !== undefined) {
        shifts.rushExplosive += rush;
        shifts.rushGain += rush;
    }
    const pass = context.goal.pass[yardsToGoal - 1];
    if (pass !== undefined) {
        shifts.passExplosive += pass;
        shifts.passGain += pass;
    }
    return shifts;
}
/** Fourth down: how the lead (the offense's, in points) and the distance change going for it and kicking. */
export function fourthDownShifts(context, lead, quarter, distance) {
    if (!context)
        return { go: 0, kick: 0 };
    const { fourth } = context;
    const leadBucket = bucket(lead, fourth.leads) + (quarter >= 4 ? fourth.leads.length : 0);
    return {
        go: fourth.go.level + fourth.go.lead[leadBucket],
        kick: fourth.kick.level + fourth.kick.distance[bucket(distance, context.distances)] + fourth.kick.lead[leadBucket],
    };
}
