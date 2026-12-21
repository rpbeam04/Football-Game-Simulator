/** Shapes shared by the whole engine. The engine is pure: no file, network or console access. */
/**
 * The yes/no questions a run or pass is made of. Each team has one offense and
 * one defense rating per question, as a z-score: 0 = average FBS team, +1 = one
 * typical spread better. Positive is always good for the team that has it.
 * Must match SKILLS in scripts/fit.py.
 */
export const SKILLS = [
    "sack", "interception", "completion", "passExplosive", "passGain", "rushExplosive", "rushGain", "fumble",
];
export const COLLEGE_RULES = { tryFrom: 3, overtime: { kind: "college" }, ties: false };
