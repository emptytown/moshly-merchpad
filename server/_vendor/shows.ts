/**
 * Shows kept in Moshly, for app servers: save one, say that this tool holds details on it,
 * and delete those details when the user deletes the show in Moshly.
 *
 * Vendored into each app (copy this file, do not edit the copy). Source of
 * truth: emptytown/moshly-modules, modules/MoshlyShows/shows.ts.
 * Zero dependencies; needs a global fetch (Node 18+).
 *
 * `userId` is always the Moshly user id from SSO. `ref` is the tool's own id for what it
 * holds (letters, digits, - and _, 64 at most): Moshly opens the tool with `?open=<ref>`.
 */

export interface MoshlyShowInput {
  /** A UUID made by the client, so that a repeated request can't make a second show. */
  id: string;
  title: string;
  projectId: string;
  /** YYYY-MM-DD, and HH:MM or "" when not known: local to where the show is. */
  date: string;
  time: string;
  location: string;
  status: "tentative" | "confirmed";
}

export interface DeletedShow {
  /** The Moshly show id. */
  id: string;
  /** What this tool said it holds on it. */
  ref: string;
  userId: string;
}

export interface MoshlyShowsOptions {
  appId: string;
  /** MOSHLY_APP_SECRET. Without it nothing is sent. */
  appSecret: string;
  hubUrl?: string;
}

export interface ShowCleanerOptions extends MoshlyShowsOptions {
  /** Deletes everything this user has in the tool on that show. If it throws, it is tried again later. */
  deleteDetails: (show: DeletedShow) => Promise<void>;
  intervalMs?: number;
}

const TIMEOUT_MS = 12_000;
const CHECK_EVERY_MS = 2 * 60 * 1000;
const RETRY_AFTER_MS = [2_000, 15_000, 60_000];
/** How long a link that Moshly confirmed is not sent again. */
const KNOWN_FOR_MS = 10 * 60 * 1000;

/** `status` is what moshly.io answered, 0 when it couldn't be reached. */
export class MoshlyShowsError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = "MoshlyShowsError";
  }
}

async function call(options: MoshlyShowsOptions, method: "GET" | "PUT" | "PATCH", query = "", body?: unknown): Promise<any> {
  if (!options.appSecret) throw new MoshlyShowsError("MOSHLY_APP_SECRET is not set", 0);
  const url = `${(options.hubUrl || "https://moshly.io").replace(/\/+$/, "")}/api/internal/shows${query}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${options.appSecret}`, "X-Moshly-App": options.appId, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new MoshlyShowsError(err instanceof Error ? err.message : String(err), 0);
  }
  const data = (await res.json().catch(() => null)) as { error?: string } | null;
  if (!res.ok || !data) throw new MoshlyShowsError(`moshly.io answered ${res.status} ${data?.error ?? ""}`.trim(), res.status);
  return data;
}

export function createMoshlyShows(options: MoshlyShowsOptions) {
  /** What Moshly last confirmed, per show: a tool that saves by itself would send the same link every time. */
  const known = new Map<string, { ref: string | null; at: number }>();
  /** The last link wanted per show: an older one still being retried must not win over it. */
  const wanted = new Map<string, symbol>();

  /** Tells Moshly once. A show that isn't there any more is not an error: there is nothing to link. */
  async function send(userId: string, id: string, ref: string | null): Promise<void> {
    try {
      await call(options, "PATCH", "", { userId, id, ref });
    } catch (err) {
      if (!(err instanceof MoshlyShowsError) || err.status !== 404) throw err;
    }
  }

  return {
    /** Saves the user's show in Moshly: a new one, or changes to one that exists. Throws MoshlyShowsError (404: it no longer exists). */
    async save(userId: string, show: MoshlyShowInput, create: boolean): Promise<void> {
      await call(options, "PUT", "", { userId, create, show });
    },

    /**
     * This tool holds details on the show, as `ref`; null when it no longer does. Never throws and
     * needs no waiting for: if moshly.io can't be reached it tries again for about a minute.
     */
    async link(userId: string, id: string, ref: string | null): Promise<void> {
      if (!options.appSecret) return;
      const key = `${userId}:${id}`;
      const before = known.get(key);
      const mine = Symbol();
      wanted.set(key, mine);
      try {
        if (before && before.ref === ref && Date.now() - before.at < KNOWN_FOR_MS) return;
        for (let attempt = 0; ; attempt++) {
          try {
            await send(userId, id, ref);
            if (wanted.get(key) === mine) known.set(key, { ref, at: Date.now() });
            return;
          } catch (err) {
            known.delete(key);
            const retryable = err instanceof MoshlyShowsError && (err.status === 0 || err.status === 429 || err.status >= 500);
            if (!retryable || attempt >= RETRY_AFTER_MS.length) {
              console.warn("[shows] not linked:", { id, error: err instanceof Error ? err.message : err });
              return;
            }
            await new Promise((resolve) => {
              const timer = setTimeout(resolve, RETRY_AFTER_MS[attempt]);
              (timer as { unref?: () => void }).unref?.();
            });
            if (wanted.get(key) !== mine) return;
          }
        }
      } finally {
        if (wanted.get(key) === mine) wanted.delete(key);
        if (known.size > 5_000) known.clear();
      }
    },
  };
}

/** Asks moshly.io which shows were deleted, deletes this tool's details on them and confirms each one. Returns how many. */
export async function cleanDeletedShows(options: ShowCleanerOptions): Promise<number> {
  const { deleted } = (await call(options, "GET", "?deleted=1")) as { deleted?: DeletedShow[] };
  let done = 0;
  for (const show of deleted ?? []) {
    if (!show.id || !show.ref || !show.userId) continue;
    try {
      await options.deleteDetails(show);
      await call(options, "PATCH", "", { userId: show.userId, id: show.id, ref: null });
      done += 1;
    } catch (err) {
      console.error("[shows] details not deleted, will try again:", { id: show.id, error: err instanceof Error ? err.message : err });
    }
  }
  return done;
}

/**
 * Cleans when the server starts and every 2 minutes while it is up, like the Peek wiper
 * (an idle Fly machine stops after a few minutes). Does nothing without a secret.
 */
export function startShowCleaner(options: ShowCleanerOptions): void {
  if (!options.appSecret) return;
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const done = await cleanDeletedShows(options);
      if (done) console.info(`[shows] deleted the details of ${done} show(s)`);
    } catch (err) {
      console.warn("[shows] could not check for deleted shows:", err instanceof Error ? err.message : err);
    } finally {
      running = false;
    }
  };
  void run();
  const timer = setInterval(run, options.intervalMs ?? CHECK_EVERY_MS);
  (timer as { unref?: () => void }).unref?.();
}
