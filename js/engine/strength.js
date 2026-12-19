import { SKILLS } from "./types.js";
/** The team with every offense and defense rating moved by the same amount (z-score units). */
export function withStrength(team, shift) {
    if (shift === 0)
        return team;
    const move = (ratings) => Object.fromEntries(SKILLS.map((s) => [s, ratings[s] + shift]));
    return { ...team, offense: move(team.offense), defense: move(team.defense) };
}
