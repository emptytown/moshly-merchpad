/**
 * What MerchPad keeps on this device belongs to one Moshly account: each account has its own
 * IndexedDB database and its own localStorage keys, so a second account on the same phone never
 * sees, or uploads, what the first one did.
 *
 * Before accounts were separated everything lived in the unsuffixed `merchpad` database and keys.
 * Those now belong to one account, chosen once (see `claimUnsuffixedData`).
 */

import { openDB } from 'idb';

const BASE_DB = 'merchpad';
const OWNER_KEY = 'mp_device_owner';
const LAST_USER_KEY = 'mp_last_user';
const CHECK_TIMEOUT_MS = 6_000;

let account: { id: string; suffix: string } | null = null;

function current() {
  if (!account) throw new Error('No account opened: call openAccount() first');
  return account;
}

export const accountId = () => current().id;
export const accountDbName = () => BASE_DB + current().suffix;
/** The localStorage key for this account. */
export const accountKey = (key: string) => key + current().suffix;

/** Must finish before anything reads the device's data. */
export async function openAccount(userId: string): Promise<void> {
  const ownsUnsuffixed = await claimUnsuffixedData(userId);
  account = { id: userId, suffix: ownsUnsuffixed ? '' : `:${userId}` };
}

/**
 * True if the unsuffixed data is this account's. The first account to open MerchPad takes it,
 * unless the server says that the rows in it were saved by somebody else.
 */
async function claimUnsuffixedData(userId: string): Promise<boolean> {
  const owner = localStorage.getItem(OWNER_KEY);
  if (owner) return owner === userId;

  const ids = await unsuffixedRowIds();
  if (ids.length > 0) {
    try {
      const res = await fetch('/api/sync/owner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
        signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`server responded ${res.status}`);
      const { mine, others } = (await res.json()) as { mine: number; others: number };
      if (others > mine) return false;
    } catch (err) {
      // No answer: open the data, so a sale is never blocked, and ask again next time
      console.warn('[MerchPad] Could not check whose data is on this device:', err);
      return true;
    }
  }
  localStorage.setItem(OWNER_KEY, userId);
  return true;
}

async function unsuffixedRowIds(): Promise<string[]> {
  // No version and no upgrade: opens the database as it is
  const db = await openDB(BASE_DB);
  const ids: string[] = [];
  for (const store of ['products', 'shows', 'sessions']) {
    if (db.objectStoreNames.contains(store)) {
      ids.push(...(await db.getAllKeys(store, undefined, 50)).map(String));
    }
  }
  const isNew = db.objectStoreNames.length === 0;
  db.close();
  if (isNew) await new Promise<void>((resolve) => {
    // Opening it created an empty version 1, which would skip the upgrade in db.ts
    const req = indexedDB.deleteDatabase(BASE_DB);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
  return ids;
}

// ── Last signed-in user, so MerchPad opens without network ─────────────────

export interface KnownUser { id: string; email: string; role: string; plan: string; peekEndsAt?: number }

export function readLastUser(): KnownUser | null {
  try {
    const user = JSON.parse(localStorage.getItem(LAST_USER_KEY) ?? 'null') as KnownUser | null;
    if (!user?.id) return null;
    return user.peekEndsAt && user.peekEndsAt <= Date.now() ? null : user;
  } catch {
    return null;
  }
}

export function saveLastUser(user: KnownUser | null): void {
  try {
    if (user) localStorage.setItem(LAST_USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(LAST_USER_KEY);
  } catch { /* storage blocked */ }
}
