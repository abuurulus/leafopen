/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/wasm';
import type { InferenceRequest, InferenceResponse } from './protocol';

let session: ort.InferenceSession | null = null;
let backend = 'wasm';
let initializePromise: Promise<{ backend: string; loadMs: number; warmupMs: number }> | null = null;

const ctx = self as unknown as DedicatedWorkerGlobalScope;

function post(message: InferenceResponse) {
  ctx.postMessage(message);
}

/**
 * Read a previously cached response directly from Cache Storage. A service
 * worker may not intercept fetches made by a dedicated worker (and dynamic
 * imports of the ORT runtime certainly bypass it), so the inference worker
 * reads the model and WASM runtime from the same caches the app populated.
 * This is what makes an offline reload classify without a network.
 */
async function cachedResponse(url: string): Promise<Response | undefined> {
  if (typeof caches === 'undefined') return undefined;
  for (const name of await caches.keys()) {
    const cache = await caches.open(name);
    const hit = await cache.match(url);
    if (hit) return hit;
  }
  return undefined;
}

async function configureRuntimeFromCache() {
  const base = new URL(`${import.meta.env.BASE_URL}ort/`, ctx.location.origin).href;
  ort.env.wasm.numThreads =
    typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated
      ? Math.max(1, Math.min(4, navigator.hardwareConcurrency || 1))
      : 1;
  ort.env.wasm.simd = true;
  ort.env.wasm.proxy = false;
  ort.env.logLevel = 'error';

  const mjsUrl = new URL('ort-wasm-simd-threaded.mjs', base).href;
  const wasmUrl = new URL('ort-wasm-simd-threaded.wasm', base).href;
  const [mjs, wasm] = await Promise.all([cachedResponse(mjsUrl), cachedResponse(wasmUrl)]);
  if (mjs && wasm) {
    ort.env.wasm.wasmPaths = {
      mjs: URL.createObjectURL(await mjs.blob()),
      wasm: URL.createObjectURL(await wasm.blob()),
    };
  } else {
    ort.env.wasm.wasmPaths = base;
  }
}

async function initialize(modelUrl: string) {
  if (initializePromise) return initializePromise;
  initializePromise = (async () => {
    const started = performance.now();
    await configureRuntimeFromCache();
    try {
      const cachedModel = await cachedResponse(modelUrl);
      session = cachedModel
        ? await ort.InferenceSession.create(new Uint8Array(await cachedModel.arrayBuffer()), {
            executionProviders: ['wasm'],
            graphOptimizationLevel: 'all',
          })
        : await ort.InferenceSession.create(modelUrl, {
            executionProviders: ['wasm'],
            graphOptimizationLevel: 'all',
          });
      backend = 'wasm';
    } catch (error) {
      initializePromise = null;
      throw error;
    }
    const loadMs = performance.now() - started;

    // Warm up once so the first field photo does not pay JIT cost.
    const warmStarted = performance.now();
    try {
      const warm = new ort.Tensor('float32', new Float32Array(3 * 224 * 224), [1, 3, 224, 224]);
      await session.run({ images: warm });
    } catch {
      // Warm-up failure is non-fatal if the real run works.
    }
    const warmupMs = performance.now() - warmStarted;
    return { backend, loadMs, warmupMs };
  })();
  return initializePromise;
}

ctx.onmessage = async (event: MessageEvent<InferenceRequest>) => {
  const message = event.data;
  if (message.type === 'dispose') {
    await session?.release();
    session = null;
    initializePromise = null;
    return;
  }

  if (message.type === 'init') {
    try {
      const info = await initialize(message.modelUrl);
      post({ type: 'ready', ...info });
    } catch (error) {
      post({
        type: 'init-error',
        message: error instanceof Error ? error.message : String(error),
      });
    }
    return;
  }

  if (message.type === 'classify') {
    if (!session) {
      post({ type: 'error', requestId: message.requestId, message: 'Model is not loaded yet.' });
      return;
    }
    const started = performance.now();
    try {
      const tensor = new ort.Tensor('float32', message.data, [1, 3, 224, 224]);
      const output = await session.run({ images: tensor });
      const logitsTensor = output.logits ?? output[session.outputNames[0]];
      const logits = Array.from(logitsTensor.data as Float32Array);
      post({
        type: 'result',
        requestId: message.requestId,
        logits,
        backend,
        latencyMs: performance.now() - started,
      });
    } catch (error) {
      post({
        type: 'error',
        requestId: message.requestId,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
};
