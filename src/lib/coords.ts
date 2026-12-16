/** Nether <-> Overworld coordinate maths (pure). One Nether block is eight Overworld blocks; height (y) never changes. */

export type Coord = { x: number; z: number; y?: number };

/** World border: Minecraft refuses coordinates beyond this. */
export const MAX_COORD = 29_999_984;

const norm = (n: number) => (n === 0 ? 0 : n); // never -0

/** Overworld -> Nether: divide by 8 and round down. */
export function overworldToNether(x: number, z: number, y?: number): Coord {
  return { x: norm(Math.floor(x / 8)), ...(y !== undefined ? { y } : {}), z: norm(Math.floor(z / 8)) };
}

/** Nether -> Overworld: multiply by 8 (the portal lands in the 8x8 block starting here). */
export function netherToOverworld(x: number, z: number, y?: number): Coord {
  return { x: norm(Math.floor(x * 8)), ...(y !== undefined ? { y } : {}), z: norm(Math.floor(z * 8)) };
}

/** A typed coordinate: whole or decimal number inside the world border, otherwise null (blank, text, NaN, too big). */
export function parseCoord(text: string, max: number = MAX_COORD): number | null {
  const t = text.trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) && Math.abs(n) <= max ? n : null;
}

/** "x, y, z" as players read it in the F3 screen (y left out when unknown). */
export function formatCoord(c: Coord): string {
  return [c.x, c.y, c.z].filter((v): v is number => v !== undefined).join(", ");
}

/** Largest coordinate that can be typed in each direction so the result stays inside the world border. */
export const MAX_NETHER_INPUT = Math.floor(MAX_COORD / 8);
