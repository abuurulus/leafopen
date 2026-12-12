import { create } from 'zustand';
import { inference, type ModelLoadInfo } from '../lib/inference-client';

interface ModelStore {
  status: 'idle' | 'loading' | 'ready' | 'error';
  info?: ModelLoadInfo;
  error?: string;
  startedAt?: number;
  load: () => Promise<void>;
  retry: () => Promise<void>;
}

export const useModel = create<ModelStore>((set, get) => ({
  status: 'idle',
  load: async () => {
    if (get().status === 'loading' || get().status === 'ready') return;
    set({ status: 'loading', startedAt: Date.now(), error: undefined });
    try {
      const info = await inference.init();
      set({ status: 'ready', info });
    } catch (error) {
      set({
        status: 'error',
        error: error instanceof Error ? error.message : 'The on-device model failed to load.',
      });
    }
  },
  retry: async () => {
    set({ status: 'idle', error: undefined });
    await get().load();
  },
}));
