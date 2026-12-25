/**
 * Moshly Peek slot, for app servers: 24 hours with a paid app, then its data goes.
 *
 * Vendored into each app (copy this file, do not edit the copy). Source of
 * truth: emptytown/moshly-modules, modules/MoshlyPeek/peek.ts.
 * Zero dependencies; needs a global fetch (Node 18+).
 *
 * moshly.io decides who may peek and what to wipe. The app does two things:
 * 1. ends the session at `peekEndsAt` (in the sso/verify answer);
 * 2. deletes what the user made during the peek, when moshly.io says so.
 */

/** `peekEndsAt` (ms) from the sso/verify answer, or undefined for a normal sign-in. */
export function peekEndOf(data: unknown): number | undefined {
  const value = (data as { peekEndsAt?: unknown } | null | undefined)?.peekEndsAt;
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** True once a peek session is over. Sessions without `peekEndsAt` never are. */
export function peekIsOver(peekEndsAt: number | undefined, now = Date.now()): boolean {
  return peekEndsAt !== undefined && now >= peekEndsAt;
}

/** How long a session may last: the app's normal length, or less in the Peek slot. */
export function sessionLengthMs(normalMs: number, peekEndsAt: number | undefined, now = Date.now()): number {
  return peekEndsAt === undefined ? normalMs : Math.max(0, Math.min(normalMs, peekEndsAt - now));
}

export interface PeekWipe {
  id: string;
  /** Moshly user id. */
  userId: string;
  /** The account's email, for apps that find their users by it. */
  email?: string;
  /** Delete only what was created from this moment (ms) on: older data is not from the peek. */
  dataSince: number;
  /** The account was deleted: everything goes (`dataSince` is 1), also what other tools share. */
  accountDeleted?: boolean;
}

export interface PeekWiperOptions {
  appId: string;
  appSecret: string;
  hubUrl?: string;
  /** Deletes one user's peek data. If it throws, the wipe is tried again next time. */
  wipe: (wipe: PeekWipe) => Promise<void>;
  intervalMs?: number;
}

const CHECK_EVERY_MS = 2 * 60 * 1000;
const TIMEOUT_MS = 10_000;

/** Asks moshly.io what to wipe, wipes it and confirms each one. Returns how many were wiped. */
export async function runPeekWipes(options: PeekWiperOptions): Promise<number> {
  const url = `${(options.hubUrl || "https://moshly.io").replace(/\/+$/, "")}/api/internal/peek/wipes`;
  const headers = {
    Authorization: `Bearer ${options.appSecret}`,
    "X-Moshly-App": options.appId,
    "Content-Type": "application/json",
  };
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`moshly.io answered ${res.status}`);
  const { wipes } = (await res.json()) as { wipes?: PeekWipe[] };

  let done = 0;
  for (const wipe of wipes ?? []) {
    // Without a user and a date, "delete from here on" could mean everything.
    if (!wipe.id || !wipe.userId || !Number.isFinite(wipe.dataSince) || wipe.dataSince <= 0) continue;
    try {
      await options.wipe(wipe);
      const confirmed = await fetch(url, {
        method: "POST", headers, body: JSON.stringify({ id: wipe.id }), signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!confirmed.ok) throw new Error(`confirm answered ${confirmed.status}`);
      done += 1;
    } catch (err) {
      console.error("[peek] wipe failed, will try again:", { id: wipe.id, error: err instanceof Error ? err.message : err });
    }
  }
  return done;
}

/**
 * Runs the wipes when the server starts and every 2 minutes while it is up. Often, because Fly
 * stops an idle machine after a few minutes: with a longer wait, a server that was already up
 * when an account was deleted would stop before checking, and keep the data until the next visit.
 * Does nothing without a secret.
 */
export function startPeekWiper(options: PeekWiperOptions): void {
  if (!options.appSecret) return;
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const done = await runPeekWipes(options);
      if (done) console.info(`[peek] wiped ${done} finished peek(s)`);
    } catch (err) {
      console.warn("[peek] could not check for finished peeks:", err instanceof Error ? err.message : err);
    } finally {
      running = false;
    }
  };
  void run();
  const timer = setInterval(run, options.intervalMs ?? CHECK_EVERY_MS);
  (timer as { unref?: () => void }).unref?.();
}
