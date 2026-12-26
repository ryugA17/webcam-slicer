import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchPalms, palmFromPose, trackHand, videoToStage, type Pose } from './hands.ts';

const poseWith = (joints: Record<number, [number, number, number]>): Pose =>
  Array.from({ length: 17 }, (_, i) => {
    const [x, y, score] = joints[i] ?? [0, 0, 0];
    return { x, y, score };
  });

test('the stage mirrors the video and crops it like object-fit: cover', () => {
  assert.deepEqual(videoToStage({ x: 0, y: 0 }, 2, 2), { x: 2, y: 0 });
  assert.deepEqual(videoToStage({ x: 0.5, y: 0.5 }, 4 / 3, 2), { x: 1, y: 0.5 });
  // A 1:1 video on a 2:1 stage doubles in size, so its top quarter is cropped off.
  assert.deepEqual(videoToStage({ x: 1, y: 0.25 }, 1, 2), { x: 0, y: 0 });
  // A 2:1 video on a 1:1 stage keeps its height, so its left quarter is cropped off.
  assert.deepEqual(videoToStage({ x: 0.75, y: 1 }, 2, 1), { x: 0, y: 1 });
});

test('the palm sits past the wrist, away from the elbow', () => {
  const palm = palmFromPose(poseWith({ 7: [0.5, 0.8, 0.9], 9: [0.5, 0.6, 0.9] }), 'left');
  assert.ok(palm && palm.x === 0.5 && palm.y < 0.6 && palm.y > 0.5);
});

test('an uncertain wrist is no hand', () => {
  assert.equal(palmFromPose(poseWith({ 10: [0.5, 0.5, 0.1] }), 'right'), null);
});

test('a swipe produces a fast stroke, and jitter produces a slow one', () => {
  const { hand } = trackHand(null, { x: 0.5, y: 0.5 }, 1);
  assert.ok(trackHand(hand, { x: 0.65, y: 0.5 }, 1.033).stroke!.speed > 2);
  assert.ok(trackHand(hand, { x: 0.505, y: 0.5 }, 1.033).stroke!.speed < 0.2);
});

test('a hand survives one dropped detection, then disappears', () => {
  const { hand } = trackHand(null, { x: 0.5, y: 0.5 }, 1);
  assert.equal(trackHand(hand, null, 1.05).hand, hand);
  assert.equal(trackHand(hand, null, 1.5).hand, null);
});

const handAt = (x: number) => trackHand(null, { x, y: 0.5 }, 1).hand;
const at = (x: number) => ({ x, y: 0.5 });

test('mixed-up labels go back to the hands they belong to', () => {
  const hands = { left: handAt(0.4), right: handAt(1.3) };
  assert.deepEqual(matchPalms(hands, { left: at(1.2), right: at(0.5) }), { left: at(0.5), right: at(1.2) });
  assert.deepEqual(matchPalms(hands, { left: at(0.5), right: at(1.2) }), { left: at(0.5), right: at(1.2) });
});

test('one visible palm goes to the nearer hand, and a new palm keeps its label', () => {
  const hands = { left: handAt(0.4), right: handAt(1.3) };
  assert.deepEqual(matchPalms(hands, { left: at(1.2), right: null }), { left: null, right: at(1.2) });
  assert.deepEqual(matchPalms({ left: null, right: null }, { left: at(1.2), right: null }), { left: at(1.2), right: null });
});

test('both wrists on one arm move only that hand', () => {
  const hands = { left: handAt(0.4), right: handAt(1.3) };
  assert.deepEqual(matchPalms(hands, { left: at(0.52), right: at(0.5) }), { left: at(0.52), right: null });
});

test('hands brought together are still two hands', () => {
  const palms = { left: at(0.8), right: at(0.88) };
  assert.deepEqual(matchPalms({ left: handAt(0.78), right: handAt(0.9) }, palms), palms);
});

test('a fast hand hidden for two frames still completes its swipe', () => {
  const { hand } = trackHand(null, { x: 0.5, y: 0.5 }, 1);
  assert.ok(trackHand(hand, { x: 1.2, y: 0.5 }, 1.1).stroke);
});

test('an impossible jump teleports the hand without cutting anything', () => {
  const { hand } = trackHand(null, { x: 0.2, y: 0.5 }, 1);
  const swapped = trackHand(hand, { x: 1.4, y: 0.5 }, 1.033);
  assert.equal(swapped.stroke, null);
  assert.equal(swapped.hand!.at.x, 1.4);
});
