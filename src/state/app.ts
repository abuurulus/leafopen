import { create } from 'zustand';
import type { Sample, Session, Settings } from '../types';
import { DEFAULT_SETTINGS, emptyStats, statsFromSamples } from '../types';
import * as db from '../lib/db';

const SETTINGS_KEY = 'leafopen.settings.v1';
const CURRENT_SESSION_KEY = 'leafopen.currentSession.v1';

/** Guards against React StrictMode's double effect and any concurrent init calls. */
let initPromise: Promise<void> | null = null;

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export interface AppState {
  ready: boolean;
  error?: string;
  sessions: Session[];
  currentSessionId?: string;
  samples: Sample[];
  settings: Settings;
  storage: { usage: number; quota: number };

  init: () => Promise<void>;
  createSession: (input: { name: string; cropId: string }) => Promise<Session>;
  selectSession: (id: string) => Promise<void>;
  renameSession: (id: string, name: string) => Promise<void>;
  deleteSession: (id: string) => Promise<void>;
  setCropLock: (
    cropId: string,
    cropScan?: Session['cropScan'],
  ) => Promise<void>;
  refreshSamples: () => Promise<void>;
  recount: () => Promise<void>;
  addSample: (sample: Sample, blob: Blob) => Promise<void>;
  updateSample: (id: string, patch: Partial<Sample>) => Promise<void>;
  removeSample: (id: string) => Promise<void>;
  updateSettings: (patch: Partial<Settings>) => void;
  refreshStorage: () => Promise<void>;
}

function sessionName(cropLabel: string): string {
  const date = new Date().toLocaleDateString(undefined, {
    day: '2-digit',
    month: 'short',
  });
  return `${cropLabel} field · ${date}`;
}

export const useApp = create<AppState>((set, get) => ({
  ready: false,
  sessions: [],
  samples: [],
  settings: loadSettings(),
  storage: { usage: 0, quota: 0 },

  init: () => {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      try {
        void navigator.storage?.persist?.();
        const sessions = await db.listSessions();
        let currentSessionId = localStorage.getItem(CURRENT_SESSION_KEY) ?? undefined;

        if (!sessions.length) {
          const session: Session = {
            id: crypto.randomUUID(),
            name: sessionName('Rice'),
            cropId: 'rice',
            createdAt: Date.now(),
            updatedAt: Date.now(),
            stats: emptyStats(),
          };
          await db.saveSession(session);
          sessions.push(session);
          currentSessionId = session.id;
        }

        if (!currentSessionId || !sessions.some((s) => s.id === currentSessionId)) {
          currentSessionId = sessions[0].id;
        }
        localStorage.setItem(CURRENT_SESSION_KEY, currentSessionId);
        const samples = await db.listSamples(currentSessionId);
        set({ ready: true, sessions, currentSessionId, samples });
        void get().refreshStorage();
      } catch (error) {
        set({
          ready: true,
          error:
            error instanceof Error
              ? `Local storage is unavailable: ${error.message}`
              : 'Local storage is unavailable.',
        });
      }
    })();
    return initPromise;
  },

  createSession: async ({ name, cropId }) => {
    const session: Session = {
      id: crypto.randomUUID(),
      name: name.trim() || sessionName(cropId),
      cropId,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      stats: emptyStats(),
    };
    await db.saveSession(session);
    localStorage.setItem(CURRENT_SESSION_KEY, session.id);
    set((state) => ({
      sessions: [session, ...state.sessions],
      currentSessionId: session.id,
      samples: [],
    }));
    void get().refreshStorage();
    return session;
  },

  selectSession: async (id) => {
    const session = get().sessions.find((s) => s.id === id);
    if (!session) return;
    localStorage.setItem(CURRENT_SESSION_KEY, id);
    const samples = await db.listSamples(id);
    set({ currentSessionId: id, samples });
  },

  renameSession: async (id, name) => {
    const session = get().sessions.find((s) => s.id === id);
    if (!session) return;
    const next = { ...session, name: name.trim() || session.name, updatedAt: Date.now() };
    await db.saveSession(next);
    set((state) => ({
      sessions: state.sessions.map((s) => (s.id === id ? next : s)),
    }));
  },

  deleteSession: async (id) => {
    await db.removeSession(id);
    const remaining = get().sessions.filter((s) => s.id !== id);
    let currentSessionId = get().currentSessionId;
    if (currentSessionId === id) {
      if (!remaining.length) {
        const session = await get().createSession({
          name: sessionName('Rice'),
          cropId: 'rice',
        });
        currentSessionId = session.id;
        set({ sessions: [session], samples: [], currentSessionId });
        return;
      }
      currentSessionId = remaining[0].id;
      localStorage.setItem(CURRENT_SESSION_KEY, currentSessionId);
      const samples = await db.listSamples(currentSessionId);
      set({ sessions: remaining, currentSessionId, samples });
    } else {
      set({ sessions: remaining });
    }
  },

  setCropLock: async (cropId, cropScan) => {
    const state = get();
    const session = state.sessions.find((s) => s.id === state.currentSessionId);
    if (!session) return;
    const next: Session = {
      ...session,
      cropId,
      cropScan: cropScan ?? session.cropScan,
      updatedAt: Date.now(),
    };
    await db.saveSession(next);
    set((s) => ({
      sessions: s.sessions.map((x) => (x.id === next.id ? next : x)),
    }));
  },

  refreshSamples: async () => {
    const id = get().currentSessionId;
    if (!id) return;
    const samples = await db.listSamples(id);
    const session = get().sessions.find((s) => s.id === id);
    if (session) {
      const next = { ...session, stats: statsFromSamples(samples), updatedAt: Date.now() };
      await db.saveSession(next);
      set((state) => ({
        samples,
        sessions: state.sessions.map((s) => (s.id === id ? next : s)),
      }));
    } else {
      set({ samples });
    }
    void get().refreshStorage();
  },

  recount: async () => {
    const state = get();
    const id = state.currentSessionId;
    const session = state.sessions.find((s) => s.id === id);
    if (!session) return;
    const next = { ...session, stats: statsFromSamples(state.samples), updatedAt: Date.now() };
    await db.saveSession(next);
    set((s) => ({ sessions: s.sessions.map((x) => (x.id === id ? next : x)) }));
  },

  addSample: async (sample, blob) => {
    await db.saveSample(sample, blob);
    const samples = [sample, ...get().samples];
    const session = get().sessions.find((s) => s.id === sample.sessionId);
    if (session) {
      const next = { ...session, stats: statsFromSamples(samples), updatedAt: Date.now() };
      await db.saveSession(next);
      set((state) => ({
        samples,
        sessions: state.sessions.map((s) => (s.id === next.id ? next : s)),
      }));
    } else {
      set({ samples });
    }
    void get().refreshStorage();
  },

  updateSample: async (id, patch) => {
    const existing = get().samples.find((s) => s.id === id);
    if (!existing) return;
    const next = { ...existing, ...patch };
    if (next.status === 'unusable' && next.excluded) next.excluded = false;
    await db.saveSampleMetadata(next);
    const samples = get().samples.map((s) => (s.id === id ? next : s));
    const session = get().sessions.find((s) => s.id === next.sessionId);
    if (session) {
      const nextSession = { ...session, stats: statsFromSamples(samples), updatedAt: Date.now() };
      await db.saveSession(nextSession);
      set((state) => ({
        samples,
        sessions: state.sessions.map((s) => (s.id === nextSession.id ? nextSession : s)),
      }));
    } else {
      set({ samples });
    }
  },

  removeSample: async (id) => {
    await db.deleteSample(id);
    const samples = get().samples.filter((s) => s.id !== id);
    const session = get().sessions.find((s) => s.id === get().currentSessionId);
    if (session) {
      const next = { ...session, stats: statsFromSamples(samples), updatedAt: Date.now() };
      await db.saveSession(next);
      set((state) => ({
        samples,
        sessions: state.sessions.map((s) => (s.id === next.id ? next : s)),
      }));
    } else {
      set({ samples });
    }
    void get().refreshStorage();
  },

  updateSettings: (patch) => {
    const settings = { ...get().settings, ...patch };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    set({ settings });
  },

  refreshStorage: async () => {
    const storage = await db.storageEstimate();
    set({ storage });
  },
}));
