// MerchPad ↔ moshly.io: AI and quotas through the shared Moshly client
// (server/_vendor/moshly.ts, vendored from emptytown/moshly-modules MoshlyAI).
// MerchPad holds no AI provider key. To add an AI feature: register
// "merchpad.<action>" with its credit cost on moshly.io (functions/api/_ai.js),
// then call moshly.ai.chat({ userId, feature, messages }) — userId is the
// Moshly user id from the session (readSession(req).id).
import { createMoshlyClient } from "./_vendor/moshly.js";
import { createMoshlyShows } from "./_vendor/shows.js";

export const moshly = createMoshlyClient({
  appId: "merchpad",
  appSecret: process.env.MOSHLY_APP_SECRET ?? "",
  hubUrl: process.env.MOSHLY_HUB_URL,
});

/**
 * Saves shows to Moshly and says which of them MerchPad has. A show has the same id here and there, so
 * MerchPad can say so of every show it saves: moshly.io ignores the ones it doesn't know.
 */
export const moshlyShows = createMoshlyShows({
  appId: "merchpad",
  appSecret: process.env.MOSHLY_APP_SECRET ?? "",
  hubUrl: process.env.MOSHLY_HUB_URL,
});

/** This month's quotas and AI feature costs, or null if moshly.io can't be reached. */
export const getQuotaOverview = (userId: string) => moshly.quota.overview(userId);
