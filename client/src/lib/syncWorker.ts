import { useSyncExternalStore } from 'react';
import { accountId } from './account';
import { countPendingSyncItems, getPendingSyncItems, markSyncItemDone, onSyncQueued, SyncQueueItem } from './db';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const SYNC_BATCH_SIZE = 50;
const SYNC_INTERVAL_MS = 30_000; // 30 seconds when online
const REQUEST_TIMEOUT_MS = 30_000;
const MAX_ATTEMPTS = 5;
const BASE_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 60_000;

// ---------------------------------------------------------------------------
// State, shown to the user by SyncNotice
// ---------------------------------------------------------------------------

export type SyncProblem = 'offline' | 'signed-out' | 'server';
export interface SyncState {
  /** Changes that are only on this device. */
  pending: number;
  /** Why the last try could not save them; null if it could. */
  problem: SyncProblem | null;
}

let state: SyncState = { pending: 0, problem: null };
const listeners = new Set<() => void>();

function setSyncState(next: Partial<SyncState>): void {
  const merged = { ...state, ...next };
  if (merged.pending === state.pending && merged.problem === state.problem) return;
  state = merged;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const useSyncState = () => useSyncExternalStore(subscribe, () => state);

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Sends the account's queue, whichever project each change belongs to. Returns the stop function. */
export function startSyncWorker(): () => void {
  const run = () => {
    flushQueue().catch((err) => console.error('[SyncWorker] Could not read the queue:', err));
  };
  const goneOffline = () => setSyncState({ problem: 'offline' });
  const refreshCount = async () => setSyncState({ pending: await countPendingSyncItems() });

  run(); // immediate first attempt
  const intervalId = setInterval(run, SYNC_INTERVAL_MS);
  const stopCounting = onSyncQueued(() => { refreshCount().catch(() => { /* counted again on the next run */ }); });
  window.addEventListener('online', run);
  window.addEventListener('offline', goneOffline);

  return () => {
    clearInterval(intervalId);
    stopCounting();
    window.removeEventListener('online', run);
    window.removeEventListener('offline', goneOffline);
  };
}

/** The record an item saves: a product, a sale… Starting and ending a session save the same one. */
function recordOf({ id, projectId, type, payload }: SyncQueueItem): string {
  const { id: recordId, key } = payload as { id?: string; key?: string };
  return [type.replace(/_(upsert|update|delete|start|end)$/, ''), projectId, recordId ?? key ?? id].join(':');
}

/**
 * Each item holds its whole record, so only the last one of a record counts. The ones before it
 * must not be sent: if one failed and the last did not, the next try would put the old one back.
 * The last one takes the place of the first, so a session still goes before its sales.
 */
export function latestOfEach(items: SyncQueueItem[]): { latest: SyncQueueItem[]; replaced: SyncQueueItem[] } {
  const byRecord = new Map<string, SyncQueueItem>();
  const replaced: SyncQueueItem[] = [];
  for (const item of items) {
    const before = byRecord.get(recordOf(item));
    if (before) replaced.push(before);
    byRecord.set(recordOf(item), item);
  }
  return { latest: Array.from(byRecord.values()), replaced };
}

let isSyncing = false;

async function flushQueue(): Promise<void> {
  if (isSyncing) return;
  isSyncing = true;

  try {
    const { latest: pending, replaced } = latestOfEach(await getPendingSyncItems());
    await Promise.all(replaced.map(({ id }) => markSyncItemDone(id)));
    setSyncState({ pending: pending.length });
    if (!navigator.onLine) {
      setSyncState({ problem: 'offline' });
      return;
    }

    let problem: SyncProblem | null = null;
    for (let offset = 0; offset < pending.length; offset += SYNC_BATCH_SIZE) {
      const batchProblem = await sendBatch(pending.slice(offset, offset + SYNC_BATCH_SIZE));
      problem = batchProblem ?? problem;
      // Without a server or a session the next batch would fail too
      if (batchProblem === 'offline' || batchProblem === 'signed-out') break;
    }
    // Nothing was sent, so nothing says that a session that had ended is back
    if (pending.length === 0 && state.problem === 'signed-out') return;
    setSyncState({ pending: await countPendingSyncItems(), problem });
  } finally {
    isSyncing = false;
  }
}

// ---------------------------------------------------------------------------
// Internal
// ---------------------------------------------------------------------------

/** Sends one batch, trying again if the server fails. Returns why it was not all saved, or null. */
async function sendBatch(items: SyncQueueItem[]): Promise<SyncProblem | null> {
  const body = JSON.stringify({
    // The server refuses the batch if the browser has since signed in as somebody else
    userId: accountId(),
    items: items.map(({ id, projectId, type, payload, createdAt }) => ({ id, projectId, type, payload, createdAt })),
  });

  for (let attempt = 1; ; attempt++) {
    let problem: SyncProblem;
    try {
      const res = await fetch('/api/sync/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        credentials: 'include', // sends the mp_session cookie
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (res.ok) {
        const data = (await res.json()) as { processed: string[]; failed: Array<{ id: string; error: string }> };
        await Promise.all(data.processed.map((id) => markSyncItemDone(id)));
        if (data.failed.length === 0) return null;
        console.warn('[SyncWorker] Some items failed:', data.failed);
        return 'server';
      }
      if (res.status === 401) return 'signed-out';
      if (res.status < 500) {
        console.warn('[SyncWorker] Batch rejected by server:', res.status);
        return 'server';
      }
      problem = 'server';
    } catch {
      problem = 'offline'; // no answer: no network, or too weak
    }

    setSyncState({ problem });
    if (attempt >= MAX_ATTEMPTS) return problem;
    await sleep(Math.min(BASE_BACKOFF_MS * Math.pow(2, attempt - 1), MAX_BACKOFF_MS));
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
