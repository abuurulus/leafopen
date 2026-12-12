export type InferenceRequest =
  | { type: 'init'; modelUrl: string }
  | { type: 'classify'; requestId: string; data: Float32Array }
  | { type: 'dispose' };

export type InferenceResponse =
  | { type: 'ready'; backend: string; loadMs: number; warmupMs: number }
  | { type: 'init-error'; message: string }
  | {
      type: 'result';
      requestId: string;
      logits: number[];
      backend: string;
      latencyMs: number;
    }
  | { type: 'error'; requestId: string; message: string };

export interface InferenceResult {
  logits: number[];
  backend: string;
  latencyMs: number;
}
