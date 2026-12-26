import { distance, type Stroke, type Vec } from './geometry.ts';

export type Keypoint = Vec & { score: number };
export type Side = 'left' | 'right';

/** MoveNet's 17 keypoints in model order, normalised 0..1 to the unmirrored video frame. */
export type Pose = Keypoint[];

export type Hand = { at: Vec; seenAt: number; trail: { at: Vec; time: number }[] };
export type Hands = Record<Side, Hand | null>;

const JOINTS: Record<Side, { elbow: number; wrist: number }> = {
  left: { elbow: 7, wrist: 9 },
  right: { elbow: 8, wrist: 10 },
};
/** Blurred, fast wrists score 0.2 to 0.3 and are still placed correctly. Below 0.2 the position is wrong. */
const MIN_SCORE = 0.2;
const PALM_REACH = 0.35;
const LOST_AFTER = 0.2;
const TRAIL_SECONDS = 0.16;
/** In stage heights per second. No hand moves faster, so a longer jump is a tracking error. */
const MAX_SPEED = 10;
/** Matching a palm to an unseen hand costs as much as moving a seen one this far. */
const NEW_HAND_COST = 0.6;
/** Palms this close together, on hands that were just apart, are one hand detected twice. */
const SAME_PALM = 0.12;

/** Maps a video point onto a stage that shows the video mirrored with `object-fit: cover`. */
export function videoToStage(point: Vec, videoAspect: number, stageAspect: number): Vec {
  const scale = Math.max(stageAspect / videoAspect, 1);
  return {
    x: stageAspect / 2 + (0.5 - point.x) * videoAspect * scale,
    y: 0.5 + (point.y - 0.5) * scale,
  };
}

export function palmFromPose(pose: Pose, side: Side): Vec | null {
  const wrist = pose[JOINTS[side].wrist];
  const elbow = pose[JOINTS[side].elbow];
  if (!wrist || wrist.score < MIN_SCORE) return null;
  if (!elbow || elbow.score < MIN_SCORE) return wrist;
  return {
    x: wrist.x + (wrist.x - elbow.x) * PALM_REACH,
    y: wrist.y + (wrist.y - elbow.y) * PALM_REACH,
  };
}

/**
 * MoveNet can mix up left and right, or put both wrists on one arm, when hands move fast.
 * Gives each palm to the hand that was just nearest to it.
 */
export function matchPalms(hands: Hands, palms: Record<Side, Vec | null>): Record<Side, Vec | null> {
  if (hands.left && hands.right && palms.left && palms.right) {
    const oneHand = distance(palms.left, palms.right) < SAME_PALM && distance(hands.left.at, hands.right.at) > SAME_PALM * 2;
    if (oneHand) {
      const leftIsNearer = distance(hands.left.at, palms.left) < distance(hands.right.at, palms.right);
      return leftIsNearer ? { left: palms.left, right: null } : { left: null, right: palms.right };
    }
  }
  const cost = (hand: Hand | null, palm: Vec | null) => (!palm ? 0 : hand ? distance(hand.at, palm) : NEW_HAND_COST);
  const asLabelled = cost(hands.left, palms.left) + cost(hands.right, palms.right);
  const swapped = cost(hands.left, palms.right) + cost(hands.right, palms.left);
  return swapped < asLabelled ? { left: palms.right, right: palms.left } : palms;
}

/** Folds one detection into a hand. `time` is in seconds. */
export function trackHand(hand: Hand | null, seen: Vec | null, time: number): { hand: Hand | null; stroke: Stroke | null } {
  if (!seen) return { hand: hand && time - hand.seenAt < LOST_AFTER ? hand : null, stroke: null };

  const elapsed = hand ? time - hand.seenAt : 0;
  if (!hand || elapsed <= 0 || elapsed > LOST_AFTER || distance(hand.at, seen) > MAX_SPEED * elapsed) {
    return { hand: { at: seen, seenAt: time, trail: [{ at: seen, time }] }, stroke: null };
  }

  // Slow movement is mostly model jitter, so smooth it. Fast movement is a swipe, so follow it closely.
  const follow = Math.min(0.95, 0.35 + (distance(hand.at, seen) / elapsed) * 0.4);
  const at = {
    x: hand.at.x + (seen.x - hand.at.x) * follow,
    y: hand.at.y + (seen.y - hand.at.y) * follow,
  };
  const trail = [...hand.trail.filter((p) => time - p.time < TRAIL_SECONDS), { at, time }];
  return {
    hand: { at, seenAt: time, trail },
    stroke: { from: hand.at, to: at, speed: distance(hand.at, at) / elapsed },
  };
}
