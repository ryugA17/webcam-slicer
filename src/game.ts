import { strokeHitsCircle, type Stroke, type Vec } from './geometry.ts';

export const FRUITS = ['lemon', 'lime', 'orange', 'grapefruit'] as const;
export type Fruit = (typeof FRUITS)[number];
export type ItemKind = Fruit | 'bomb';

export type Item = {
  kind: ItemKind;
  at: Vec;
  velocity: Vec;
  radius: number;
  angle: number;
  spin: number;
};

export type Phase =
  | { kind: 'ready'; starter: Item }
  | { kind: 'playing'; elapsed: number; timeLeft: number; nextLaunch: number; items: Item[]; score: number; streak: number }
  | { kind: 'over'; score: number; best: number; isRecord: boolean; elapsed: number; starter: Item };

export type Game = { phase: Phase; best: number };

export type GameEvent =
  | { kind: 'started'; item: Item; stroke: Stroke }
  | { kind: 'sliced'; item: Item; stroke: Stroke; points: number; streak: number }
  | { kind: 'exploded'; item: Item }
  | { kind: 'missed'; item: Item }
  | { kind: 'finished'; score: number; isRecord: boolean };

export const ROUND_SECONDS = 60;
export const BOMB_PENALTY = 5;
export const RESTART_DELAY = 2;
/** Slower than this is a resting hand. It cuts nothing, so holding still is always safe. */
export const MIN_SLICE_SPEED = 0.7;
const GRAVITY = 0.9;
const POINTS = 10;
const FRUIT_PER_MULTIPLIER = 5;
const MAX_MULTIPLIER = 5;
const BOMBS_FROM = 8;
const RADIUS: Record<ItemKind, number> = { lemon: 0.066, lime: 0.062, orange: 0.078, grapefruit: 0.092, bomb: 0.068 };

type Random = () => number;

export const multiplierFor = (streak: number) => Math.min(MAX_MULTIPLIER, 1 + Math.floor(streak / FRUIT_PER_MULTIPLIER));

const starterAt = (stageWidth: number): Item => ({
  kind: 'orange',
  at: { x: stageWidth / 2, y: 0.66 },
  velocity: { x: 0, y: 0 },
  radius: 0.11,
  angle: 0,
  spin: 0.5,
});

export const newGame = (stageWidth: number, best: number): Game => ({
  best,
  phase: { kind: 'ready', starter: starterAt(stageWidth) },
});

export const canStart = (phase: Phase) =>
  phase.kind === 'ready' || (phase.kind === 'over' && phase.elapsed >= RESTART_DELAY);

const drift = (item: Item, dt: number, gravity: number): Item => ({
  ...item,
  at: { x: item.at.x + item.velocity.x * dt, y: item.at.y + item.velocity.y * dt },
  velocity: { x: item.velocity.x, y: item.velocity.y + gravity * dt },
  angle: item.angle + item.spin * dt,
});

function launch(stageWidth: number, elapsed: number, random: Random): Item {
  const isBomb = elapsed > BOMBS_FROM && random() < 0.12 + 0.12 * (elapsed / ROUND_SECONDS);
  const kind = isBomb ? 'bomb' : FRUITS[Math.floor(random() * FRUITS.length)]!;
  const radius = RADIUS[kind];
  const startY = 1 + radius;
  const peakY = 0.18 + random() * 0.3;
  const rise = Math.sqrt(2 * GRAVITY * (startY - peakY));
  const flightSeconds = (2 * rise) / GRAVITY;
  const startX = stageWidth * (0.15 + random() * 0.7);
  const landX = stageWidth * (0.25 + random() * 0.5);
  return {
    kind,
    radius,
    at: { x: startX, y: startY },
    velocity: { x: (landX - startX) / flightSeconds, y: -rise },
    angle: random() * Math.PI * 2,
    spin: (random() - 0.5) * 5,
  };
}

const launchGap = (elapsed: number, random: Random) => (1.05 - 0.6 * (elapsed / ROUND_SECONDS)) * (0.7 + random() * 0.6);

const strokeThrough = (strokes: Stroke[], item: Item) =>
  strokes.find((s) => s.speed >= MIN_SLICE_SPEED && strokeHitsCircle(s, item.at, item.radius));

/** Advances the game by `dt` seconds. */
export function step(
  game: Game,
  strokes: Stroke[],
  dt: number,
  stageWidth: number,
  random: Random = Math.random,
): { game: Game; events: GameEvent[] } {
  const { phase } = game;

  if (phase.kind !== 'playing') {
    const starter = { ...drift(phase.starter, dt, 0), at: starterAt(stageWidth).at };
    const stroke = canStart(phase) ? strokeThrough(strokes, starter) : undefined;
    if (stroke) {
      return {
        game: { ...game, phase: { kind: 'playing', elapsed: 0, timeLeft: ROUND_SECONDS, nextLaunch: 0.8, items: [], score: 0, streak: 0 } },
        events: [{ kind: 'started', item: starter, stroke }],
      };
    }
    const waiting: Phase = phase.kind === 'over' ? { ...phase, starter, elapsed: phase.elapsed + dt } : { ...phase, starter };
    return { game: { ...game, phase: waiting }, events: [] };
  }

  const events: GameEvent[] = [];
  const elapsed = phase.elapsed + dt;
  let { timeLeft, nextLaunch, score, streak } = phase;
  timeLeft -= dt;
  nextLaunch -= dt;

  const items: Item[] = [];
  for (const previous of phase.items) {
    const item = drift(previous, dt, GRAVITY);
    const stroke = strokeThrough(strokes, item);
    if (stroke && item.kind === 'bomb') {
      timeLeft -= BOMB_PENALTY;
      streak = 0;
      events.push({ kind: 'exploded', item });
    } else if (stroke) {
      streak += 1;
      const points = POINTS * multiplierFor(streak);
      score += points;
      events.push({ kind: 'sliced', item, stroke, points, streak });
    } else if (item.velocity.y > 0 && item.at.y > 1 + item.radius) {
      if (item.kind !== 'bomb') {
        streak = 0;
        events.push({ kind: 'missed', item });
      }
    } else {
      items.push(item);
    }
  }

  if (timeLeft <= 0) {
    const isRecord = score > game.best;
    const best = Math.max(score, game.best);
    events.push({ kind: 'finished', score, isRecord });
    return { game: { best, phase: { kind: 'over', score, best, isRecord, elapsed: 0, starter: starterAt(stageWidth) } }, events };
  }

  if (nextLaunch <= 0) {
    items.push(launch(stageWidth, elapsed, random));
    nextLaunch = launchGap(elapsed, random);
  }
  return { game: { ...game, phase: { kind: 'playing', elapsed, timeLeft, nextLaunch, items, score, streak } }, events };
}
