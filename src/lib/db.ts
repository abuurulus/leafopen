import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Sample, Session } from '../types';

interface LeafOpenDB extends DBSchema {
  sessions: {
    key: string;
    value: Session;
    indexes: { 'by-updated': number };
  };
  samples: {
    key: string;
    value: Sample;
    indexes: { 'by-session': string; 'by-session-created': [string, number] };
  };
  files: {
    key: string;
    value: { id: string; blob: Blob };
  };
}

let dbPromise: Promise<IDBPDatabase<LeafOpenDB>> | null = null;

function db() {
  if (!dbPromise) {
    dbPromise = openDB<LeafOpenDB>('leafopen', 1, {
      upgrade(database) {
        const sessions = database.createObjectStore('sessions', { keyPath: 'id' });
        sessions.createIndex('by-updated', 'updatedAt');

        const samples = database.createObjectStore('samples', { keyPath: 'id' });
        samples.createIndex('by-session', 'sessionId');
        samples.createIndex('by-session-created', ['sessionId', 'createdAt']);

        database.createObjectStore('files', { keyPath: 'id' });
      },
    });
  }
  return dbPromise;
}

export async function listSessions(): Promise<Session[]> {
  const all = await (await db()).getAllFromIndex('sessions', 'by-updated');
  return all.reverse();
}

export async function getSession(id: string): Promise<Session | undefined> {
  return (await db()).get('sessions', id);
}

export async function saveSession(session: Session): Promise<void> {
  await (await db()).put('sessions', session);
}

export async function removeSession(id: string): Promise<void> {
  const database = await db();
  const samples = await database.getAllFromIndex('samples', 'by-session', id);
  const tx = database.transaction(['sessions', 'samples', 'files'], 'readwrite');
  await Promise.all([
    tx.objectStore('sessions').delete(id),
    ...samples.map((s) => tx.objectStore('samples').delete(s.id)),
    ...samples.map((s) => tx.objectStore('files').delete(s.id)),
    tx.done,
  ]);
}

export async function listSamples(sessionId: string): Promise<Sample[]> {
  const samples = await (await db()).getAllFromIndex('samples', 'by-session', sessionId);
  return samples.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveSample(sample: Sample, blob?: Blob): Promise<void> {
  const database = await db();
  const tx = database.transaction(['samples', 'files'], 'readwrite');
  tx.objectStore('samples').put(sample);
  if (blob) tx.objectStore('files').put({ id: sample.id, blob });
  await tx.done;
}

export async function saveSampleMetadata(sample: Sample): Promise<void> {
  await (await db()).put('samples', sample);
}

export async function saveSamplesBatch(samples: Sample[], blobs: Blob[]): Promise<void> {
  const database = await db();
  const tx = database.transaction(['samples', 'files'], 'readwrite');
  samples.forEach((sample, index) => {
    tx.objectStore('samples').put(sample);
    tx.objectStore('files').put({ id: sample.id, blob: blobs[index] });
  });
  await tx.done;
}

export async function deleteSample(id: string): Promise<void> {
  const database = await db();
  const tx = database.transaction(['samples', 'files'], 'readwrite');
  tx.objectStore('samples').delete(id);
  tx.objectStore('files').delete(id);
  await tx.done;
}

export async function getSampleFile(id: string): Promise<Blob | undefined> {
  const row = await (await db()).get('files', id);
  return row?.blob;
}

export async function getFileMap(ids: string[]): Promise<Map<string, Blob>> {
  const database = await db();
  const tx = database.transaction('files');
  const map = new Map<string, Blob>();
  await Promise.all(
    ids.map(async (id) => {
      const row = await tx.store.get(id);
      if (row) map.set(id, row.blob);
    }),
  );
  await tx.done;
  return map;
}

export async function clearAllData(): Promise<void> {
  const database = await db();
  const tx = database.transaction(['sessions', 'samples', 'files'], 'readwrite');
  await Promise.all([
    tx.objectStore('sessions').clear(),
    tx.objectStore('samples').clear(),
    tx.objectStore('files').clear(),
    tx.done,
  ]);
}

export async function storageEstimate(): Promise<{ usage: number; quota: number }> {
  if (!navigator.storage?.estimate) return { usage: 0, quota: 0 };
  const estimate = await navigator.storage.estimate();
  return { usage: estimate.usage ?? 0, quota: estimate.quota ?? 0 };
}
