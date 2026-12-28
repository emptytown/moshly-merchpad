import { Router } from "express";
import {
  SyncItem,
  cleanupExpiredRows,
  countOwners,
  deleteProduct,
  deleteShow,
  deleteTeamMember,
  deletedShows,
  findShow,
  listProjects,
  moveStock,
  projectProducts,
  restoreProject,
  saveProduct,
  upsertProduct,
  upsertSession,
  upsertSettings,
  upsertShow,
  upsertStockAdjustment,
  upsertTallyBatch,
  upsertTeamMember,
} from "./db.js";
import { moshlyShows } from "./hub.js";
import { readSession } from "./session.js";

const MAX_BATCH_SIZE = 100;

export const syncRouter = Router();

// ---------------------------------------------------------------------------
// POST /api/sync/batch
// Receives up to MAX_BATCH_SIZE sync items, processes each, returns processed ids.
// ---------------------------------------------------------------------------

syncRouter.post("/batch", async (req, res) => {
  const userId = getUserId(req);
  if (!userId) {
    res.status(401).json({ error: "no_session" });
    return;
  }

  const { items, userId: sender } = req.body as { items?: unknown[]; userId?: unknown };
  // The page belongs to another account than the session (signed in again in another tab):
  // its sales must not be saved under this one. Pages opened before this check existed send no userId.
  if (sender !== undefined && sender !== userId) {
    res.status(401).json({ error: "other_account" });
    return;
  }
  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: "items must be a non-empty array" });
    return;
  }
  if (items.length > MAX_BATCH_SIZE) {
    res.status(400).json({ error: `batch size exceeds limit of ${MAX_BATCH_SIZE}` });
    return;
  }

  const processed: string[] = [];
  const failed: Array<{ id: string; error: string }> = [];

  for (const raw of items) {
    const item = validateSyncItem(raw);
    if (!item) {
      failed.push({ id: String((raw as Record<string, unknown>)?.id ?? "unknown"), error: "invalid_item" });
      continue;
    }

    try {
      const processedId = await dispatchSyncItem(userId, item);
      processed.push(processedId);
    } catch (err) {
      const message = err instanceof Error ? err.message : "unknown error";
      failed.push({ id: item.id, error: message });
    }
  }

  // Cleanup expired rows for each unique project in this batch (best-effort)
  const projectIdSet = new Set(items.map((i) => (i as Record<string, unknown>)?.projectId as string).filter(Boolean));
  const cleanupResults = await Promise.allSettled(Array.from(projectIdSet).map((pid) => cleanupExpiredRows(userId, pid)));
  for (const result of cleanupResults) {
    if (result.status === "rejected") {
      console.error("sync cleanup error", { userId, error: result.reason instanceof Error ? result.reason.message : result.reason });
    }
  }

  res.json({ processed, failed });
});

// ---------------------------------------------------------------------------
// GET /api/sync/projects
// The account's projects, so that a new device gets all of them.
// ---------------------------------------------------------------------------

syncRouter.get("/projects", async (req, res) => {
  const userId = getUserId(req);
  if (!userId) {
    res.status(401).json({ error: "no_session" });
    return;
  }
  try {
    res.json({ projects: await listProjects(userId) });
  } catch (err) {
    console.error("sync projects error", { userId, error: err instanceof Error ? err.message : err });
    res.status(500).json({ error: "server_error" });
  }
});

// ---------------------------------------------------------------------------
// POST /api/sync/owner { ids }
// How many of these rows, found on a device, are this account's and how many are not.
// ---------------------------------------------------------------------------

const MAX_OWNER_IDS = 200;

syncRouter.post("/owner", async (req, res) => {
  const userId = getUserId(req);
  if (!userId) {
    res.status(401).json({ error: "no_session" });
    return;
  }
  const ids = (req.body as { ids?: unknown }).ids;
  if (!Array.isArray(ids) || ids.length > MAX_OWNER_IDS || ids.some((id) => typeof id !== "string")) {
    res.status(400).json({ error: `ids must be an array of at most ${MAX_OWNER_IDS} strings` });
    return;
  }
  try {
    res.json(await countOwners(userId, ids as string[]));
  } catch (err) {
    console.error("sync owner error", { userId, error: err instanceof Error ? err.message : err });
    res.status(500).json({ error: "server_error" });
  }
});

// ---------------------------------------------------------------------------
// GET /api/sync/restore/:projectId
// Returns all data for the authenticated user's project (used on new device).
// ---------------------------------------------------------------------------

syncRouter.get("/restore/:projectId", async (req, res) => {
  const userId = getUserId(req);
  if (!userId) {
    res.status(401).json({ error: "no_session" });
    return;
  }

  const { projectId } = req.params;
  if (!projectId || typeof projectId !== "string") {
    res.status(400).json({ error: "projectId is required" });
    return;
  }

  try {
    const data = await restoreProject(userId, projectId);
    res.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown error";
    res.status(500).json({ error: message });
  }
});

// ---------------------------------------------------------------------------
// GET /api/sync/products/:projectId
// The project's products with their counts: what the account's other phones sold is in them.
// `deletedShows`: ids of its shows that were deleted in Moshly.
// ---------------------------------------------------------------------------

syncRouter.get("/products/:projectId", async (req, res) => {
  const userId = getUserId(req);
  if (!userId) {
    res.status(401).json({ error: "no_session" });
    return;
  }
  try {
    const [products, gone] = await Promise.all([
      projectProducts(userId, req.params.projectId), deletedShows(userId, req.params.projectId),
    ]);
    res.json({ products, deletedShows: gone });
  } catch (err) {
    console.error("sync products error", { userId, error: err instanceof Error ? err.message : err });
    res.status(500).json({ error: "server_error" });
  }
});

// ---------------------------------------------------------------------------
// GET /api/sync/show/:id
// One show, whichever project it is in: Moshly asked MerchPad to open it.
// ---------------------------------------------------------------------------

syncRouter.get("/show/:id", async (req, res) => {
  const userId = getUserId(req);
  if (!userId) {
    res.status(401).json({ error: "no_session" });
    return;
  }
  try {
    const show = await findShow(userId, req.params.id);
    if (show) res.json({ show });
    else res.status(404).json({ error: "not_found" });
  } catch (err) {
    console.error("sync show error", { userId, error: err instanceof Error ? err.message : err });
    res.status(500).json({ error: "server_error" });
  }
});

// ---------------------------------------------------------------------------
// DELETE /api/sync/cleanup/:projectId
// Manually trigger cleanup of expired rows for a project.
// ---------------------------------------------------------------------------

syncRouter.delete("/cleanup/:projectId", async (req, res) => {
  const userId = getUserId(req);
  if (!userId) {
    res.status(401).json({ error: "no_session" });
    return;
  }

  const { projectId } = req.params;
  if (!projectId || typeof projectId !== "string") {
    res.status(400).json({ error: "projectId is required" });
    return;
  }

  try {
    await cleanupExpiredRows(userId, projectId);
    res.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown error";
    res.status(500).json({ error: message });
  }
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function getUserId(req: import("express").Request): string | null {
  return readSession(req)?.id ?? null;
}

function validateSyncItem(raw: unknown): SyncItem | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;

  if (
    typeof item.id !== "string" ||
    typeof item.projectId !== "string" ||
    typeof item.type !== "string" ||
    typeof item.createdAt !== "string" ||
    !item.payload ||
    typeof item.payload !== "object"
  ) {
    return null;
  }

  const validTypes: SyncItem["type"][] = [
    "tally_batch",
    "stock_adjustment",
    "session_start",
    "session_end",
    "product_save",
    "stock_move",
    "product_upsert",
    "show_upsert",
    "team_member_upsert",
    "settings_update",
    "product_delete",
    "show_delete",
    "team_member_delete",
  ];

  if (!validTypes.includes(item.type as SyncItem["type"])) return null;

  return item as unknown as SyncItem;
}

async function dispatchSyncItem(userId: string, item: SyncItem): Promise<string> {
  switch (item.type) {
    case "session_start":
    case "session_end":
      return upsertSession(userId, item);
    case "tally_batch":
      return upsertTallyBatch(userId, item);
    case "stock_adjustment":
      return upsertStockAdjustment(userId, item);
    case "product_save":
      return saveProduct(userId, item);
    case "stock_move":
      return moveStock(userId, item);
    case "product_upsert":
      return upsertProduct(userId, item);
    case "product_delete":
      return deleteProduct(userId, item);
    case "show_upsert": {
      const done = await upsertShow(userId, item);
      const id = item.payload.id as string;
      void moshlyShows.link(userId, id, id);
      return done;
    }
    case "show_delete": {
      const done = await deleteShow(userId, item);
      void moshlyShows.link(userId, item.payload.id as string, null);
      return done;
    }
    case "team_member_upsert":
      return upsertTeamMember(userId, item);
    case "team_member_delete":
      return deleteTeamMember(userId, item);
    case "settings_update":
      return upsertSettings(userId, item);
  }
}
