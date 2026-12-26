import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOMB_PENALTY, RESTART_DELAY, ROUND_SECONDS, newGame, step, type Game, type GameEvent, type Item, type ItemKind } from './game.ts';
import type { Stroke, Vec } from './geometry.ts';

const WIDTH = 16 / 9;
const DT = 1 / 60;

const swipe = (at: Vec, speed = 3): Stroke => ({ from: { x: at.x - 0.1, y: at.y }, to: { x: at.x + 0.1, y: at.y }, speed });

const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

function started(best = 0): Game {
  const game = newGame(WIDTH, best);
  assert.equal(game.phase.kind, 'ready');
  const starter = (game.phase as { starter: Item }).starter;
  const next = step(game, [swipe(starter.at)], DT, WIDTH);
  assert.equal(next.game.phase.kind, 'playing');
  return next.game;
}

function withItem(game: Game, kind: ItemKind): { game: Game; item: Item } {
  assert.ok(game.phase.kind === 'playing');
  const item: Item = { kind, at: { x: 0.9, y: 0.5 }, velocity: { x: 0, y: 0 }, radius: 0.07, angle: 0, spin: 0 };
  return { game: { ...game, phase: { ...game.phase, nextLaunch: 99, items: [item] } }, item };
}

function play(game: Game, choose: (items: Item[]) => Stroke[], maxSeconds = ROUND_SECONDS + 1) {
  const random = seeded(7);
  const events: GameEvent[] = [];
  let seconds = 0;
  while (game.phase.kind === 'playing' && seconds < maxSeconds) {
    const next = step(game, choose(game.phase.items), DT, WIDTH, random);
    game = next.game;
    events.push(...next.events);
    seconds += DT;
  }
  return { game, events, seconds };
}

test('a resting hand on the starter does not start the round', () => {
  const game = newGame(WIDTH, 0);
  const at = (game.phase as { starter: Item }).starter.at;
  assert.equal(step(game, [swipe(at, 0.2)], DT, WIDTH).game.phase.kind, 'ready');
});

test('slicing fruit scores and removes it', () => {
  const { game, item } = withItem(started(), 'lime');
  const next = step(game, [swipe(item.at)], DT, WIDTH);
  assert.ok(next.game.phase.kind === 'playing');
  assert.equal(next.game.phase.score, 10);
  assert.equal(next.game.phase.items.length, 0);
});

test('a swipe that passes beside the fruit leaves it flying', () => {
  const { game, item } = withItem(started(), 'lime');
  const next = step(game, [swipe({ x: item.at.x, y: item.at.y - 0.2 })], DT, WIDTH);
  assert.ok(next.game.phase.kind === 'playing');
  assert.equal(next.game.phase.score, 0);
  assert.equal(next.game.phase.items.length, 1);
});

test('the fifth fruit in a row is worth double, and a bomb resets that and costs time', () => {
  let game = started();
  for (let i = 0; i < 5; i++) {
    const ready = withItem(game, 'lemon');
    game = step(ready.game, [swipe(ready.item.at)], DT, WIDTH).game;
  }
  assert.ok(game.phase.kind === 'playing');
  assert.equal(game.phase.score, 60);

  const before = game.phase.timeLeft;
  const bomb = withItem(game, 'bomb');
  game = step(bomb.game, [swipe(bomb.item.at)], DT, WIDTH).game;
  assert.ok(game.phase.kind === 'playing');
  assert.equal(game.phase.streak, 0);
  assert.equal(game.phase.score, 60);
  assert.ok(Math.abs(before - game.phase.timeLeft - BOMB_PENALTY - DT) < 1e-9);
});

test('an idle round lasts 60 seconds, scores nothing, and reports every fruit as missed', () => {
  const { game, events, seconds } = play(started(), () => []);
  assert.ok(game.phase.kind === 'over');
  assert.ok(Math.abs(seconds - ROUND_SECONDS) < 0.1);
  assert.equal(game.phase.score, 0);
  assert.ok(events.filter((e) => e.kind === 'missed').length > 40);
});

test('every launched item crosses the stage where a player can reach it', () => {
  const peaks = new Map<number, number>();
  play(started(), (items) => {
    for (const item of items) {
      assert.ok(item.at.x > 0.1 * WIDTH && item.at.x < 0.9 * WIDTH);
      peaks.set(item.spin, Math.min(peaks.get(item.spin) ?? 1, item.at.y));
    }
    return [];
  });
  const landed = [...peaks.values()].slice(0, -8);
  assert.ok(landed.length > 40);
  for (const peak of landed) assert.ok(peak > 0.15 && peak < 0.52, `peak ${peak}`);
});

test('a perfect player sets a record, and can only restart after the delay', () => {
  const { game, events } = play(started(100), (items) =>
    items.filter((i) => i.kind !== 'bomb' && i.velocity.y > 0).map((i) => ({ from: i.at, to: i.at, speed: 3 })),
  );
  assert.ok(game.phase.kind === 'over');
  assert.equal(game.phase.isRecord, true);
  assert.equal(game.best, game.phase.score);
  assert.equal(events.filter((e) => e.kind === 'missed').length, 0);

  const again = [swipe(game.phase.starter.at)];
  assert.equal(step(game, again, DT, WIDTH).game.phase.kind, 'over');
  const waited = step(game, [], RESTART_DELAY, WIDTH).game;
  assert.equal(step(waited, again, DT, WIDTH).game.phase.kind, 'playing');
});
