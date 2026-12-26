import './style.css';
import { sounds, unlockAudio } from './audio.ts';
import { canStart, multiplierFor, newGame, step, type Game, type GameEvent } from './game.ts';
import type { Stroke, Vec } from './geometry.ts';
import { matchPalms, palmFromPose, trackHand, videoToStage, type Hands, type Side } from './hands.ts';
import { Renderer } from './render.ts';
import { TrackerError, closeCamera, loadDetector, openCamera, trackPoses } from './tracker.ts';

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const video = element<HTMLVideoElement>('camera');
const canvas = element<HTMLCanvasElement>('stage');
const title = element('title');
const message = element('message');
const actions = element('actions');
const footnote = element('footnote');
const panel = element('panel');
const hud = element('hud');
const score = element('score');
const multiplier = element('multiplier');
const time = element('time');
const hint = element('hint');

const BEST_KEY = 'pulp.best';
const HINT_AFTER = 1.5;

type Input = 'camera' | 'pointer';

const renderer = new Renderer(canvas);
const stageWidth = () => innerWidth / innerHeight;
const now = () => performance.now() / 1000;

let hands: Hands = { left: null, right: null };
let strokes: Stroke[] = [];
let handsSeenAt = 0;

function moveHand(side: Side, seen: Vec | null, at: number): void {
  const { hand, stroke } = trackHand(hands[side], seen, at);
  hands = { ...hands, [side]: hand };
  if (stroke) strokes.push(stroke);
  if (hand) handsSeenAt = at;
}

function loadBest(): number {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    return 0;
  }
}

function saveBest(best: number): void {
  try {
    localStorage.setItem(BEST_KEY, String(best));
  } catch {
    // Storage is blocked in some private windows. The best score then lasts until the tab closes.
  }
}

function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

function showSetup(heading: string, text: string, canChoose: boolean): void {
  document.body.dataset.screen = 'welcome';
  setText(title, heading);
  setText(message, text);
  panel.hidden = false;
  actions.hidden = footnote.hidden = !canChoose;
  hud.hidden = hint.hidden = true;
}

function showGame({ phase }: Game, input: Input): void {
  const playing = phase.kind === 'playing';
  panel.hidden = playing;
  hud.hidden = !playing;
  hint.hidden = input !== 'camera' || now() - handsSeenAt < HINT_AFTER;

  switch (phase.kind) {
    case 'ready':
      setText(title, 'Pulp');
      setText(message, input === 'camera' ? 'Swipe a hand through the orange to start' : 'Swipe through the orange to start');
      break;
    case 'playing':
      setText(score, String(phase.score));
      setText(multiplier, multiplierFor(phase.streak) > 1 ? `x${multiplierFor(phase.streak)}` : '');
      setText(time, String(Math.ceil(phase.timeLeft)));
      time.classList.toggle('low', phase.timeLeft <= 10);
      break;
    case 'over':
      setText(title, String(phase.score));
      setText(
        message,
        (phase.isRecord ? 'New best score.' : `Your best is ${phase.best}.`) +
          (canStart(phase) ? ' Swipe the orange to play again.' : ''),
      );
      break;
  }
}

function react(event: GameEvent, game: Game): void {
  renderer.react(event);
  switch (event.kind) {
    case 'started':
      return sounds.slice(0);
    case 'sliced':
      return sounds.slice(event.streak);
    case 'exploded':
      return sounds.explode();
    case 'missed':
      return sounds.miss();
    case 'finished':
      saveBest(game.best);
      return sounds.finish();
  }
}

/** Runs the game until the returned function is called. */
function runGame(input: Input): () => void {
  let game = newGame(stageWidth(), loadBest());
  let previous = now();
  let frame = 0;
  hands = { left: null, right: null };
  strokes = [];
  handsSeenAt = previous;
  document.body.dataset.screen = 'game';
  actions.hidden = footnote.hidden = true;

  const tick = () => {
    const at = now();
    // A hidden tab stops ticking. The cap makes the game pause there instead of skipping ahead.
    const dt = Math.min(at - previous, 0.05);
    previous = at;

    const next = step(game, strokes, dt, stageWidth());
    strokes = [];
    game = next.game;
    for (const event of next.events) react(event, game);
    renderer.draw(game.phase, hands, at, dt);
    showGame(game, input);
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(frame);
    canvas.getContext('2d')!.clearRect(0, 0, canvas.width, canvas.height);
  };
}

async function playWithCamera(): Promise<void> {
  unlockAudio();
  showSetup('Pulp', 'Starting the camera and loading hand tracking', false);
  let stop = () => {};
  const loading = loadDetector();
  try {
    const [, detector] = await Promise.all([openCamera(video), loading]);
    stop = runGame('camera');
    const unplugged = new Promise<never>((_, reject) => {
      const [track] = (video.srcObject as MediaStream).getVideoTracks();
      track!.addEventListener('ended', () => reject(new TrackerError('The camera disconnected. Plug it back in, then try again.')));
    });
    const tracking = trackPoses(video, detector, (pose, at) => {
      const locate = (side: Side) => {
        const palm = palmFromPose(pose, side);
        return palm && videoToStage(palm, video.videoWidth / video.videoHeight, stageWidth());
      };
      const palms = matchPalms(hands, { left: locate('left'), right: locate('right') });
      moveHand('left', palms.left, at);
      moveHand('right', palms.right, at);
    });
    await Promise.race([unplugged, tracking]);
  } catch (error) {
    stop();
    closeCamera(video);
    // The camera can fail while the detector is still loading, so close it whenever it arrives.
    loading.then((detector) => detector.close(), () => {});
    if (!(error instanceof TrackerError)) console.error(error);
    showSetup('Oh, pips', error instanceof TrackerError ? error.message : 'Hand tracking stopped. Try again.', true);
  }
}

function playWithPointer(): void {
  unlockAudio();
  canvas.addEventListener('pointermove', (event) => {
    moveHand('right', { x: event.clientX / innerHeight, y: event.clientY / innerHeight }, now());
  });
  runGame('pointer');
}

element('use-camera').addEventListener('click', () => void playWithCamera());
element('use-mouse').addEventListener('click', playWithPointer);
