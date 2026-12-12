import type { InferenceRequest, InferenceResponse, InferenceResult } from '../workers/protocol';

export interface ModelLoadInfo {
  backend: string;
  loadMs: number;
  warmupMs: number;
}

type Job = {
  requestId: string;
  data: Float32Array;
  priority: 'interactive' | 'batch';
  resolve: (result: InferenceResult) => void;
  reject: (error: Error) => void;
};

class InferenceClient {
  private worker: Worker | null = null;
  private readyPromise: Promise<ModelLoadInfo> | null = null;
  private pending = new Map<
    string,
    { resolve: (result: InferenceResult) => void; reject: (error: Error) => void }
  >();
  private queue: Job[] = [];
  private busy = false;
  private counter = 0;

  private startWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('../workers/inference.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (event: MessageEvent<InferenceResponse>) => this.onMessage(event.data);
    worker.onerror = (event) => {
      const error = new Error(event.message || 'Inference worker crashed.');
      for (const job of this.queue) job.reject(error);
      this.queue = [];
      for (const pending of this.pending.values()) pending.reject(error);
      this.pending.clear();
      this.busy = false;
      this.worker = null;
      this.readyPromise = null;
    };
    this.worker = worker;
    return worker;
  }

  init(): Promise<ModelLoadInfo> {
    if (this.readyPromise) return this.readyPromise;
    const worker = this.startWorker();
    this.readyPromise = new Promise<ModelLoadInfo>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        reject(new Error('Model loading timed out. Check your connection and reload.'));
      }, 120_000);

      const onReady = (event: MessageEvent<InferenceResponse>) => {
        if (event.data.type === 'ready') {
          window.clearTimeout(timeout);
          worker.removeEventListener('message', onReady);
          const { backend, loadMs, warmupMs } = event.data;
          resolve({ backend, loadMs, warmupMs });
        } else if (event.data.type === 'init-error') {
          window.clearTimeout(timeout);
          worker.removeEventListener('message', onReady);
          this.readyPromise = null;
          reject(new Error(event.data.message));
        }
      };
      worker.addEventListener('message', onReady);

      const modelUrl = new URL(`${import.meta.env.BASE_URL}models/rice-v1/model.onnx`, window.location.origin).href;
      const request: InferenceRequest = { type: 'init', modelUrl };
      worker.postMessage(request);
      this.pump();
    });
    return this.readyPromise;
  }

  classify(data: Float32Array, priority: 'interactive' | 'batch' = 'interactive'): Promise<InferenceResult> {
    const requestId = `req-${++this.counter}`;
    return new Promise<InferenceResult>((resolve, reject) => {
      const job: Job = { requestId, data, priority, resolve, reject };
      if (priority === 'interactive') {
        const firstBatch = this.queue.findIndex((q) => q.priority === 'batch');
        if (firstBatch >= 0) this.queue.splice(firstBatch, 0, job);
        else this.queue.push(job);
      } else {
        this.queue.push(job);
      }
      this.pump();
    });
  }

  private pump() {
    if (this.busy) return;
    const job = this.queue.shift();
    if (!job) return;
    const worker = this.startWorker();
    this.busy = true;
    this.pending.set(job.requestId, { resolve: job.resolve, reject: job.reject });
    const request: InferenceRequest = {
      type: 'classify',
      requestId: job.requestId,
      data: job.data,
    };
    // Copy-free transfer; the tensor buffer is not needed after this point.
    worker.postMessage(request, [job.data.buffer]);
  }

  private onMessage(message: InferenceResponse) {
    if (message.type === 'result') {
      const pending = this.pending.get(message.requestId);
      this.pending.delete(message.requestId);
      this.busy = false;
      pending?.resolve({
        logits: message.logits,
        backend: message.backend,
        latencyMs: message.latencyMs,
      });
      this.pump();
    } else if (message.type === 'error') {
      const pending = this.pending.get(message.requestId);
      this.pending.delete(message.requestId);
      this.busy = false;
      pending?.reject(new Error(message.message));
      this.pump();
    } else if (message.type === 'init-error') {
      for (const job of this.queue) job.reject(new Error(message.message));
      this.queue = [];
    }
  }

  get queueLength(): number {
    return this.queue.length + (this.busy ? 1 : 0);
  }
}

export const inference = new InferenceClient();

export function softmax(logits: number[], temperature = 1): number[] {
  if (!logits.length) return [];
  const scaled = logits.map((v) => v / temperature);
  const max = Math.max(...scaled);
  const exps = scaled.map((v) => Math.exp(v - max));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((v) => v / sum);
}
