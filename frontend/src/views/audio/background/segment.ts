import workerURL from "./maskWorker.js?url&no-inline";
import solution from "@mediapipe/selfie_segmentation/selfie_segmentation.js?url";
import graph from "@mediapipe/selfie_segmentation/selfie_segmentation.binarypb?url&no-inline";
import landscape from "@mediapipe/selfie_segmentation/selfie_segmentation_landscape.tflite?url";
import loader from "@mediapipe/selfie_segmentation/selfie_segmentation_solution_wasm_bin.js?url";
import wasm from "@mediapipe/selfie_segmentation/selfie_segmentation_solution_wasm_bin.wasm?url";
import simdLoader from "@mediapipe/selfie_segmentation/selfie_segmentation_solution_simd_wasm_bin.js?url";
import simdWasm from "@mediapipe/selfie_segmentation/selfie_segmentation_solution_simd_wasm_bin.wasm?url";

const assets = {
  "selfie_segmentation.js": solution,
  "selfie_segmentation.binarypb": graph,
  "selfie_segmentation_landscape.tflite": landscape,
  "selfie_segmentation_solution_wasm_bin.js": loader,
  "selfie_segmentation_solution_wasm_bin.wasm": wasm,
  "selfie_segmentation_solution_simd_wasm_bin.js": simdLoader,
  "selfie_segmentation_solution_simd_wasm_bin.wasm": simdWasm,
};

interface Request {
  resolve(mask: ImageBitmap): void;
  reject(reason: unknown): void;
  timer: number;
}

export function createSegmenter(signal: AbortSignal): (source: HTMLCanvasElement) => Promise<ImageBitmap> {
  let worker: Worker | undefined;
  let pending: Request | undefined;
  let failure: unknown;

  function stop(reason: unknown) {
    failure = reason;
    signal.removeEventListener("abort", abort);
    worker?.terminate();
    worker = undefined;
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(reason);
      pending = undefined;
    }
  }

  const abort = () => stop(signal.reason);
  const unavailable = () => stop(new Error("Camera segmentation unavailable"));

  async function send(source: HTMLCanvasElement) {
    if (!worker) {
      worker = new Worker(workerURL, { type: "classic" });
      worker.onerror = worker.onmessageerror = unavailable;
      worker.onmessage = ({ data }) => {
        if (!(data instanceof ImageBitmap)) return unavailable();
        if (!pending) return data.close();
        clearTimeout(pending.timer);
        pending.resolve(data);
        pending = undefined;
      };
      signal.addEventListener("abort", abort, { once: true });
      worker.postMessage(assets);
    }
    const frame = await createImageBitmap(source, { resizeWidth: 256, resizeHeight: 144 });
    try {
      worker?.postMessage(frame, [frame]);
    } finally {
      frame.close();
    }
  }

  return (source) => {
    if (signal.aborted) return Promise.reject(signal.reason);
    if (failure) return Promise.reject(failure);
    if (pending) return Promise.reject(new Error("Camera segmentation already in progress"));
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => stop(new Error("Camera segmentation timed out")), worker ? 3000 : 15000);
      pending = { resolve, reject, timer };
      send(source).catch(stop);
    });
  };
}
