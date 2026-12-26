/** Stage units: height is 1, width is the window's aspect ratio, origin top left. */
export type Vec = { x: number; y: number };

export type Stroke = { from: Vec; to: Vec; speed: number };

export const distance = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);

export function strokeHitsCircle({ from, to }: Stroke, centre: Vec, radius: number): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lengthSquared = dx * dx + dy * dy;
  const along = lengthSquared === 0 ? 0 : ((centre.x - from.x) * dx + (centre.y - from.y) * dy) / lengthSquared;
  const t = Math.min(1, Math.max(0, along));
  return distance({ x: from.x + t * dx, y: from.y + t * dy }, centre) <= radius;
}
