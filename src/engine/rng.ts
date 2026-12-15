/** Small seeded generator (mulberry32). Its whole state is one number, so games replay exactly. */
export interface Rng {
  state: number;
}

export function createRng(seed: number | string): Rng {
  return { state: hashSeed(String(seed)) };
}

/** Uniform number in [0, 1) */
export function random(rng: Rng): number {
  rng.state = (rng.state + 0x6d2b79f5) >>> 0;
  let t = rng.state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function chance(rng: Rng, probability: number): boolean {
  return random(rng) < probability;
}

/** FNV-1a */
function hashSeed(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  }
  return hash >>> 0;
}
