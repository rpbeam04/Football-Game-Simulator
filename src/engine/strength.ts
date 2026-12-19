import { SKILLS, type Ratings, type Team } from "./types.ts";

/** The team with every offense and defense rating moved by the same amount (z-score units). */
export function withStrength(team: Team, shift: number): Team {
  if (shift === 0) return team;
  const move = (ratings: Ratings) => Object.fromEntries(SKILLS.map((s) => [s, ratings[s] + shift])) as Ratings;
  return { ...team, offense: move(team.offense), defense: move(team.defense) };
}
