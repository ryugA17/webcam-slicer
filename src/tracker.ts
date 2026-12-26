import type { Pose } from './hands.ts';
import type { WorkerReply, WorkerRequest } from './pose.worker.ts';

const INPUT_SIZE = 192;
const KEYPOINTS = 17;

/** An error whose message is written for the player. */
export class TrackerError extends Error {}

const CAMERA_ERRORS: Record<string, string> = {
  NotAllowedError: 'The browser blocked the camera. Allow it from the icon in the address bar, then try again.',
  NotFoundError: 'No camera found. Plug one in, then try again.',
  NotReadableError: 'Another app is using the camera. Close it, then try again.',
};

export async function openCamera(video: HTMLVideoElement): Promise<void> {
  if (!navigator.mediaDevices) {
    throw new TrackerError('Browsers only share the camera with secure pages. Open this page on localhost or over https.');
  }
  try {
    video.srcObject = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 } },
    });
    await video.play();
  } catch (error) {
    const name = error instanceof DOMException ? error.name : '';
    throw new TrackerError(CAMERA_ERRORS[name] ?? 'The camera did not start. Check that it is connected, then try again.');
  }
}

export function closeCamera(video: HTMLVideoElement): void {
  if (video.srcObject instanceof MediaStream) for (const track of video.srcObject.getTracks()) track.stop();
  video.srcObject = null;
}

export type Detector = { detect: (image: ImageData) => Promise<Float32Array>; close: () => void };

export async function loadDetector(): Promise<Detector> {
  const worker = new Worker(new URL('./pose.worker.ts', import.meta.url), { type: 'module' });
  const ask = (request: WorkerRequest) =>
    new Promise<WorkerReply>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<WorkerReply>) =>
        data.kind === 'failed' ? reject(new Error(data.reason)) : resolve(data);
      worker.onerror = (event) => reject(new Error(event.message));
      worker.postMessage(request);
    });
  try {
    await ask({ kind: 'load', modelUrl: new URL(`${import.meta.env.BASE_URL}models/movenet/model.json`, location.href).href });
  } catch (error) {
    console.error(error);
    worker.terminate();
    throw new TrackerError('Hand tracking did not load. Reload the page, or try an up-to-date browser.');
  }
  return {
    async detect(image) {
      const answer = await ask({ kind: 'detect', image });
      if (answer.kind !== 'pose') throw new Error(`Unexpected ${answer.kind} reply`);
      return answer.values;
    },
    close: () => worker.terminate(),
  };
}

const nextFrame = (video: HTMLVideoElement) =>
  new Promise<void>((resolve) => {
    if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(() => resolve());
    else requestAnimationFrame(() => resolve());
  });

/** Detects a pose on each new video frame until the camera stops. `time` is the capture time in seconds. */
export async function trackPoses(
  video: HTMLVideoElement,
  detector: Detector,
  onPose: (pose: Pose, time: number) => void,
): Promise<void> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = INPUT_SIZE;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;

  // Compare streams, not just presence, so a loop left over from a lost camera ends when a retry opens a new one.
  const stream = video.srcObject;
  let arriving = nextFrame(video);
  while (video.srcObject === stream) {
    await arriving;
    // Listen for the next frame before detecting, so one that lands meanwhile is used at once instead of skipped.
    arriving = nextFrame(video);
    if (video.srcObject !== stream) return;
    const time = performance.now() / 1000;

    // MoveNet takes a square, so fit the frame inside one and undo the padding afterwards.
    const longest = Math.max(video.videoWidth, video.videoHeight);
    const width = video.videoWidth / longest;
    const height = video.videoHeight / longest;
    const left = (1 - width) / 2;
    const top = (1 - height) / 2;
    context.fillRect(0, 0, INPUT_SIZE, INPUT_SIZE);
    context.drawImage(video, left * INPUT_SIZE, top * INPUT_SIZE, width * INPUT_SIZE, height * INPUT_SIZE);

    const values = await detector.detect(context.getImageData(0, 0, INPUT_SIZE, INPUT_SIZE));

    const pose: Pose = [];
    for (let i = 0; i < KEYPOINTS; i++) {
      pose.push({
        x: (values[i * 3 + 1]! - left) / width,
        y: (values[i * 3]! - top) / height,
        score: values[i * 3 + 2]!,
      });
    }
    onPose(pose, time);
  }
}
