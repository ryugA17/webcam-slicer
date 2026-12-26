/** Runs MoveNet away from the page's thread, so drawing and tracking never wait for each other. */
import * as tf from '@tensorflow/tfjs-core';
import { loadGraphModel } from '@tensorflow/tfjs-converter';
import { setWasmPaths } from '@tensorflow/tfjs-backend-wasm';
import plainWasm from '@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm.wasm?url';
import simdWasm from '@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm-simd.wasm?url';
import threadedWasm from '@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm-threaded-simd.wasm?url';

export type WorkerRequest = { kind: 'load'; modelUrl: string } | { kind: 'detect'; image: ImageData };
/** `values` holds y, x, score for each keypoint. */
export type WorkerReply = { kind: 'ready' } | { kind: 'pose'; values: Float32Array } | { kind: 'failed'; reason: string };

setWasmPaths({
  'tfjs-backend-wasm.wasm': plainWasm,
  'tfjs-backend-wasm-simd.wasm': simdWasm,
  'tfjs-backend-wasm-threaded-simd.wasm': threadedWasm,
});

async function load(modelUrl: string) {
  if (!(await tf.setBackend('wasm'))) throw new Error('WebAssembly backend unavailable');
  const model = await loadGraphModel(modelUrl);
  return async (image: ImageData): Promise<Float32Array> => {
    const output = tf.tidy(() => model.execute(tf.expandDims(tf.browser.fromPixels(image), 0)) as tf.Tensor);
    // Copy, because the backend's own array is a view of WebAssembly memory.
    const values = Float32Array.from(await output.data());
    output.dispose();
    return values;
  };
}

const reply = (message: WorkerReply) => self.postMessage(message);
let detect: ((image: ImageData) => Promise<Float32Array>) | undefined;

self.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  try {
    if (data.kind === 'load') {
      detect = await load(data.modelUrl);
      await detect(new ImageData(192, 192));
      reply({ kind: 'ready' });
    } else {
      reply({ kind: 'pose', values: await detect!(data.image) });
    }
  } catch (error) {
    reply({ kind: 'failed', reason: String(error) });
  }
};
