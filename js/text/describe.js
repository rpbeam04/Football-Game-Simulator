import { shortName } from "../players/attribute.js";
const PENALTY_NAMES = {
    falseStart: "false start",
    offside: "offside",
    holding: "holding",
    defensiveInterference: "pass interference",
    offensiveInterference: "offensive pass interference",
    defensivePersonalFoul: "personal foul",
    offensivePersonalFoul: "personal foul",
};
export function formatClock(seconds) {
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
export function periodName(quarter) {
    if (quarter <= 4)
        return `Q${quarter}`;
    return quarter === 5 ? "OT" : `${quarter - 4}OT`;
}
/** e.g. "3rd & 4 at ABC 35" */
export function situation(e, teams) {
    if (e.down === 0)
        return "";
    const suffix = ["st", "nd", "rd", "th"][e.down - 1];
    const distance = e.distance >= e.yardsToGoal ? "Goal" : String(e.distance);
    const own = teams[e.offense].abbr;
    const theirs = teams[e.offense === 0 ? 1 : 0].abbr;
    const spot = e.yardsToGoal === 50 ? "50" : e.yardsToGoal > 50 ? `${own} ${100 - e.yardsToGoal}` : `${theirs} ${e.yardsToGoal}`;
    return `${e.down}${suffix} & ${distance} at ${spot}`;
}
/** "J. Daniels", or the team's name when nobody was drawn for the part. */
const who = (player, fallback) => (player ? shortName(player.name) : fallback);
export function describePlay(e, teams, actors = {}) {
    const timeout = e.timeout === null ? "" : ` Timeout ${teams[e.timeout].name}.`;
    const foul = e.penalty && e.type !== "penalty"
        ? ` PENALTY: personal foul on ${teams[e.penalty.on].name}, ${e.penalty.yards} yards.`
        : "";
    return describeAction(e, teams, actors) + foul + timeout;
}
function describeAction(e, teams, actors) {
    const team = teams[e.offense].name;
    const offense = who(actors.rusher ?? actors.passer, team);
    const tackle = actors.tackler ? ` (${shortName(actors.tackler.name)})` : "";
    const to = actors.target ? ` to ${shortName(actors.target.name)}` : "";
    const defense = teams[e.offense === 0 ? 1 : 0].name;
    const gain = e.yards === 0 ? "no gain" : e.yards > 0 ? `${e.yards} yards` : `a loss of ${-e.yards}`;
    const scored = e.touchdown === null ? "" : ` TOUCHDOWN ${teams[e.touchdown].name}!`;
    const extra = (e.safety ? " SAFETY!" : "") +
        (e.turnoverOnDowns ? " Turnover on downs." : "") +
        (e.firstDown && e.touchdown === null ? " First down." : "");
    const by = () => (actors.sacker ? ` by ${shortName(actors.sacker.name)}` : "");
    const fumbled = `FUMBLE recovered by ${defense}.${scored}`;
    switch (e.type) {
        case "rush":
            if (e.result === "fumble")
                return `${offense} rush for ${gain}, ${fumbled}`;
            return `${offense} rush for ${gain}.${scored}${extra}${tackle}`;
        case "pass":
            if (e.result === "interception")
                return `${offense} pass INTERCEPTED by ${who(actors.interceptor, defense)}.${scored}`;
            if (e.result === "incomplete")
                return `${offense} pass incomplete${to}.${extra}`;
            if (e.result === "fumble")
                return `${offense} pass complete${to} for ${gain}, ${fumbled}`;
            return `${offense} pass complete${to} for ${gain}.${scored}${extra}${tackle}`;
        case "sack":
            if (e.result === "fumble")
                return `${actors.passer ? offense : `${team} QB`} sacked${by()}, ${fumbled}`;
            return `${actors.passer ? offense : `${team} QB`} sacked${by()} for ${gain}.${extra}`;
        case "kneel":
            return `${team} take a knee.`;
        case "punt":
            if (e.result === "touchback")
                return `${who(actors.kicker, team)} punt, touchback.`;
            if (e.touchdown !== null)
                return `${who(actors.kicker, team)} punt, returned by ${defense}.${scored}`;
            return `${who(actors.kicker, team)} punt, net ${e.yards} yards.`;
        case "fieldGoal":
            return `${who(actors.kicker, team)} ${e.yards}-yard field goal is ${e.result === "good" ? "GOOD" : "NO GOOD"}.`;
        case "kickoff":
            if (e.onside === "recovered")
                return `Onside kick recovered by ${teams[e.offense === 0 ? 1 : 0].name}!`;
            if (e.onside === "failed")
                return `Onside kick fails. ${team} take over.`;
            if (e.touchdown !== null)
                return `Kickoff returned by ${team}.${scored}`;
            return `${actors.kicker ? `${shortName(actors.kicker.name)} kickoff` : "Kickoff"} to ${team}, start at own ${e.yards}.`;
        case "extraPoint":
            return `${who(actors.kicker, team)} extra point is ${e.result === "good" ? "good" : "no good"}.`;
        case "twoPoint":
            return `${team} two-point try ${e.result === "good" ? "is GOOD" : "fails"}.`;
        case "penalty": {
            const against = teams[e.penalty.on].name;
            const chains = e.firstDown ? " First down." : "";
            return `PENALTY: ${PENALTY_NAMES[e.penalty.name]} on ${against}, ${e.penalty.yards} yards.${chains}`;
        }
        case "periodEnd":
            return `End of ${periodName(e.quarter)}.`;
    }
}
