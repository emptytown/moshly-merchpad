import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error(
    "Missing required env vars: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set"
  );
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

// ---------------------------------------------------------------------------
// Types (mirror of client-side interfaces)
// ---------------------------------------------------------------------------

export interface SyncItem {
  id: string;
  projectId: string;
  type:
    | "tally_batch"
    | "stock_adjustment"
    | "session_start"
    | "session_end"
    | "product_save"
    | "stock_move"
    | "product_upsert"
    | "show_upsert"
    | "team_member_upsert"
    | "settings_update"
    | "product_delete"
    | "show_delete"
    | "team_member_delete";
  payload: Record<string, unknown>;
  createdAt: string;
}

/** Reads one row to know that the database answers. */
export async function databaseIsUp(): Promise<boolean> {
  try {
    const { error } = await supabase.from("products").select("id").limit(1);
    return !error;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Upsert helpers — each returns the processed item id on success
// ---------------------------------------------------------------------------

/** Postgres: a row with this primary key is already there. */
const UNIQUE_VIOLATION = "23505";

/**
 * Creates a row of this account, or updates it if it is there. Ids come from the device, so a row
 * with this id may belong to another account: that one is never changed.
 */
async function saveOwnRow(table: string, userId: string, row: { id: string } & Record<string, unknown>): Promise<void> {
  const inserted = await supabase.from(table).insert({ ...row, user_id: userId });
  if (!inserted.error) return;
  if (inserted.error.code !== UNIQUE_VIOLATION) throw new Error(`could not save in ${table}: ${inserted.error.message}`);

  const { data, error } = await supabase.from(table).update(row).eq("id", row.id).eq("user_id", userId).select("id");
  if (error) throw new Error(`could not save in ${table}: ${error.message}`);
  if (data.length === 0) throw new Error(`could not save in ${table}: the row belongs to another account`);
}

export async function upsertSession(
  userId: string,
  item: SyncItem
): Promise<string> {
  const p = item.payload;
  const retentionDays = await getRetentionDays(userId, item.projectId);
  const expiresAt = computeExpiresAt(item.createdAt, retentionDays);

  await saveOwnRow("sale_sessions", userId, {
    // Use the record's own id so later updates (session end, voided sale) update the
    // same row instead of inserting a duplicate keyed by the sync-queue item id.
    id: (p.id as string | undefined) ?? item.id,
    project_id: item.projectId,
    show_id: p.showId,
    device_id: p.deviceId,
    rep_name: p.repName,
    stand_name: p.standName ?? null,
    session_type: p.sessionType ?? "show",
    status: p.status,
    stock_snapshot: p.stockSnapshot ?? {},
    started_at: p.startedAt,
    ended_at: p.endedAt ?? null,
    expires_at: expiresAt,
  });
  return item.id;
}

export async function upsertTallyBatch(
  userId: string,
  item: SyncItem
): Promise<string> {
  const p = item.payload;
  const retentionDays = await getRetentionDays(userId, item.projectId);
  const expiresAt = computeExpiresAt(item.createdAt, retentionDays);

  await saveOwnRow("tally_batches", userId, {
    // Use the record's own id so later updates (session end, voided sale) update the
    // same row instead of inserting a duplicate keyed by the sync-queue item id.
    id: (p.id as string | undefined) ?? item.id,
    project_id: item.projectId,
    session_id: p.sessionId,
    show_id: p.showId,
    device_id: p.deviceId,
    rep_name: p.repName,
    items: p.items ?? [],
    total_items: p.totalItems,
    total_price: p.totalPrice,
    status: p.status,
    shortfall_type: p.shortfallType ?? null,
    shortfall_amount: p.shortfallAmount ?? null,
    shortfall_reason: p.shortfallReason ?? null,
    shortfall_member_id: p.shortfallMemberId ?? null,
    confirmed_at: p.confirmedAt,
    expires_at: expiresAt,
  });
  return item.id;
}

export async function upsertStockAdjustment(
  userId: string,
  item: SyncItem
): Promise<string> {
  const p = item.payload;
  const retentionDays = await getRetentionDays(userId, item.projectId);
  const expiresAt = computeExpiresAt(item.createdAt, retentionDays);

  await saveOwnRow("stock_adjustments", userId, {
    // Use the record's own id so later updates (session end, voided sale) update the
    // same row instead of inserting a duplicate keyed by the sync-queue item id.
    id: (p.id as string | undefined) ?? item.id,
    project_id: item.projectId,
    variant_id: p.variantId,
    variant_name: p.variantName,
    session_id: p.sessionId,
    show_id: p.showId,
    delta: p.delta,
    reason: p.reason,
    notes: p.notes ?? null,
    adjusted_by: p.adjustedBy,
    adjusted_at: p.adjustedAt,
    expires_at: expiresAt,
  });
  return item.id;
}

function productRow({ projectId, payload: p }: SyncItem) {
  return {
    id: p.id as string,
    project_id: projectId,
    name: p.name,
    description: p.description ?? null,
    // Tags live in the legacy `category` column as a JSON array (no schema change)
    category: Array.isArray(p.tags) ? JSON.stringify(p.tags) : (p.category ?? null),
    status: p.status ?? "active",
    variants: p.variants ?? [],
    created_at: p.createdAt,
    updated_at: p.updatedAt,
  };
}

/** Saves a product but not its stock counts, which only change through moveStock. */
export async function saveProduct(userId: string, item: SyncItem): Promise<string> {
  const { data: saved, error } = await supabase.rpc("save_product", { p_user: userId, p_product: productRow(item) });
  if (error) throw new Error(`saveProduct failed: ${error.message}`);
  if (!saved) throw new Error("could not save in products: the row belongs to another account");
  return item.id;
}

/** Adds what a phone sold, received or moved to the counts. The same item sent twice counts once. */
export async function moveStock(userId: string, item: SyncItem): Promise<string> {
  const { productId, moves } = item.payload;
  if (typeof productId !== "string" || !Array.isArray(moves) || !moves.every(isStockMove)) {
    throw new Error("invalid stock move");
  }
  const { error } = await supabase.rpc("move_stock", {
    p_user: userId, p_id: item.id, p_project: item.projectId, p_product: productId, p_moves: moves,
  });
  if (error) throw new Error(`moveStock failed: ${error.message}`);
  return item.id;
}

function isStockMove(move: unknown): boolean {
  const { variantId, place, delta } = (move ?? {}) as Record<string, unknown>;
  return typeof variantId === "string" && (place === "road" || place === "warehouse") && Number.isInteger(delta);
}

/**
 * A whole product, counts included, as phones sent it before stock moves existed. Still needed for
 * the changes waiting on a phone when it gets the new version.
 */
export async function upsertProduct(userId: string, item: SyncItem): Promise<string> {
  await saveOwnRow("products", userId, productRow(item));
  return item.id;
}

export async function deleteProduct(
  userId: string,
  item: SyncItem
): Promise<string> {
  const { error } = await supabase
    .from("products")
    .delete()
    .eq("id", item.payload.id as string)
    .eq("user_id", userId);

  if (error) throw new Error(`deleteProduct failed: ${error.message}`);
  return item.id;
}

export async function upsertShow(
  userId: string,
  item: SyncItem
): Promise<string> {
  const p = item.payload;
  // A phone that didn't know yet must not bring back a show deleted in Moshly
  if ((await deletedShows(userId, item.projectId)).includes(p.id as string)) return item.id;

  await saveOwnRow("shows", userId, {
    id: p.id as string,
    project_id: item.projectId,
    name: p.name,
    venue: p.venue,
    date: p.date,
    city: p.city ?? null,
    status: p.status,
    created_at: p.createdAt,
  });
  return item.id;
}

export async function deleteShow(
  userId: string,
  item: SyncItem
): Promise<string> {
  const { error } = await supabase
    .from("shows")
    .delete()
    .eq("id", item.payload.id as string)
    .eq("user_id", userId);

  if (error) throw new Error(`deleteShow failed: ${error.message}`);
  return item.id;
}

/** The setting with the shows of a project that were deleted in Moshly. Only the server writes it. */
const DELETED_SHOWS_SETTING = "deleted_shows";

/** So that the account's phones take them off their lists too. */
export async function deletedShows(userId: string, projectId: string): Promise<string[]> {
  const { data, error } = await supabase.from("settings").select("value")
    .eq("user_id", userId).eq("project_id", projectId).eq("key", DELETED_SHOWS_SETTING);
  if (error) throw new Error(`could not read the deleted shows: ${error.message}`);
  const ids = (data[0]?.value as { ids?: unknown } | undefined)?.ids;
  return Array.isArray(ids) ? ids : [];
}

/** One show of the account, or null. */
export async function findShow(userId: string, id: string): Promise<Record<string, unknown> | null> {
  const { data, error } = await supabase.from("shows").select("*").eq("user_id", userId).eq("id", id);
  if (error) throw new Error(`could not read the show: ${error.message}`);
  return data[0] ?? null;
}

/**
 * The user deleted the show in Moshly, so it leaves MerchPad as if it were deleted here: what was sold
 * and the stock stay, because they are the account's sales and what is left to sell.
 */
export async function deleteMoshlyShow(userId: string, id: string): Promise<void> {
  const show = await findShow(userId, id);
  if (!show) return;
  const projectId = show.project_id as string;
  const ids = await deletedShows(userId, projectId);
  const { error } = await supabase.from("settings").upsert(
    { key: DELETED_SHOWS_SETTING, user_id: userId, project_id: projectId, value: { ids: [...ids.filter((d) => d !== id), id] } },
    { onConflict: "key,user_id,project_id" }
  );
  if (error) throw new Error(`could not note the deleted show: ${error.message}`);
  const deleted = await supabase.from("shows").delete().eq("id", id).eq("user_id", userId);
  if (deleted.error) throw new Error(`could not delete the show: ${deleted.error.message}`);
}

export async function upsertTeamMember(
  userId: string,
  item: SyncItem
): Promise<string> {
  const p = item.payload;

  await saveOwnRow("team_members", userId, {
    id: p.id as string,
    project_id: item.projectId,
    name: p.name,
    phone: p.phone ?? null,
    email: p.email ?? null,
    active: p.active ?? true,
    total_debt: p.totalDebt ?? null,
    created_at: p.createdAt,
    updated_at: p.updatedAt,
  });
  return item.id;
}

export async function deleteTeamMember(
  userId: string,
  item: SyncItem
): Promise<string> {
  const { error } = await supabase
    .from("team_members")
    .delete()
    .eq("id", item.payload.id as string)
    .eq("user_id", userId);

  if (error) throw new Error(`deleteTeamMember failed: ${error.message}`);
  return item.id;
}

export async function upsertSettings(
  userId: string,
  item: SyncItem
): Promise<string> {
  const p = item.payload;

  const { error } = await supabase.from("settings").upsert(
    {
      key: p.key as string,
      user_id: userId,
      project_id: item.projectId,
      value: p.value,
    },
    { onConflict: "key,user_id,project_id" }
  );

  if (error) throw new Error(`upsertSettings failed: ${error.message}`);
  return item.id;
}

// ---------------------------------------------------------------------------
// Restore — returns all data for a project
// ---------------------------------------------------------------------------

const PAGE_SIZE = 1000; // Supabase never answers more rows than this at once

type Rows = Record<string, unknown>[];

/** Every row of a project in a table. Throws rather than return part of them. */
async function allProjectRows(table: string, key: string, userId: string, projectId: string): Promise<Rows> {
  const rows: Rows = [];
  for (;;) {
    const { data, error } = await supabase.from(table).select("*")
      .eq("user_id", userId).eq("project_id", projectId)
      .order(key).range(rows.length, rows.length + PAGE_SIZE - 1);
    if (error) throw new Error(`could not read ${table}: ${error.message}`);
    rows.push(...data);
    if (data.length < PAGE_SIZE) return rows;
  }
}

/** A project's products with their counts, for phones that sell the same stock. */
export function projectProducts(userId: string, projectId: string): Promise<Rows> {
  return allProjectRows("products", "id", userId, projectId);
}

export async function restoreProject(userId: string, projectId: string) {
  const read = (table: string, key = "id") => allProjectRows(table, key, userId, projectId);
  const [products, shows, sessions, tallyBatches, stockAdjustments, teamMembers, settings] = await Promise.all([
    read("products"), read("shows"), read("sale_sessions"), read("tally_batches"),
    read("stock_adjustments"), read("team_members"), read("settings", "key"),
  ]);
  return { products, shows, sessions, tallyBatches, stockAdjustments, teamMembers, settings };
}

// ---------------------------------------------------------------------------
// Projects — the list of an account's projects
// ---------------------------------------------------------------------------

/** The setting that holds a project's name, colour and whether it was deleted. */
const PROJECT_SETTING = "project";

/**
 * Projects with products or shows, or that have been named. `info` is null for the ones saved
 * before names were sent to the server.
 */
export async function listProjects(userId: string): Promise<Array<{ id: string; info: unknown }>> {
  const [products, shows, named] = await Promise.all([
    supabase.from("products").select("project_id").eq("user_id", userId),
    supabase.from("shows").select("project_id").eq("user_id", userId),
    supabase.from("settings").select("project_id, value").eq("user_id", userId).eq("key", PROJECT_SETTING),
  ]);
  const error = products.error ?? shows.error ?? named.error;
  if (error) throw new Error(`listProjects failed: ${error.message}`);

  const infos = new Map<string, unknown>();
  for (const row of [...products.data!, ...shows.data!]) infos.set(row.project_id, null);
  for (const row of named.data!) infos.set(row.project_id, row.value);
  return Array.from(infos, ([id, info]) => ({ id, info }));
}

/** Of these row ids, how many were saved by this account and how many by others. */
export async function countOwners(userId: string, ids: string[]): Promise<{ mine: number; others: number }> {
  let mine = 0;
  let others = 0;
  for (const table of ["products", "shows", "sale_sessions"]) {
    const { data, error } = await supabase.from(table).select("user_id").in("id", ids);
    if (error) throw new Error(`countOwners could not read ${table}: ${error.message}`);
    for (const row of data) row.user_id === userId ? mine++ : others++;
  }
  return { mine, others };
}

// ---------------------------------------------------------------------------
// Cleanup — deletes expired rows for a project
// ---------------------------------------------------------------------------

export async function cleanupExpiredRows(
  userId: string,
  projectId: string
): Promise<void> {
  const now = new Date().toISOString();
  const tables = ["sale_sessions", "tally_batches", "stock_adjustments", "stock_moves", "audit_log"] as const;

  await Promise.all(
    tables.map((table) =>
      supabase
        .from(table)
        .delete()
        .eq("user_id", userId)
        .eq("project_id", projectId)
        .lt("expires_at", now)
    )
  );
}

// ---------------------------------------------------------------------------
// Peek slot — deletes what an account made while trying MerchPad for 24 hours
// ---------------------------------------------------------------------------

const USER_TABLES = [
  "products", "shows", "sale_sessions", "tally_batches", "stock_adjustments", "stock_moves", "team_members", "audit_log",
] as const;

/**
 * Rows older than the peek come from a plan the account had before: they stay,
 * and so do the settings, which have no date.
 * Returns the ids of the shows that went.
 */
export async function wipePeekData(userId: string, since: Date): Promise<string[]> {
  const from = since.toISOString();
  const shows = await supabase.from("shows").select("id").eq("user_id", userId).gte("created_at", from);
  if (shows.error) throw new Error(`wipePeekData could not read the shows: ${shows.error.message}`);
  const older = await Promise.all(USER_TABLES.map(async (table) => {
    const { count, error } = await supabase.from(table).select("id", { count: "exact", head: true })
      .eq("user_id", userId).lt("created_at", from);
    if (error) throw new Error(`wipePeekData could not read ${table}: ${error.message}`);
    return count ?? 0;
  }));

  for (const table of USER_TABLES) {
    const { error } = await supabase.from(table).delete().eq("user_id", userId).gte("created_at", from);
    if (error) throw new Error(`wipePeekData failed on ${table}: ${error.message}`);
  }
  if (older.every((count) => count === 0)) {
    const { error } = await supabase.from("settings").delete().eq("user_id", userId);
    if (error) throw new Error(`wipePeekData failed on settings: ${error.message}`);
  }
  return (shows.data ?? []).map((show) => show.id as string);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const DEFAULT_RETENTION_DAYS = 365;

async function getRetentionDays(userId: string, projectId: string): Promise<number> {
  const { data } = await supabase
    .from("settings")
    .select("value")
    .eq("key", "retention_days")
    .eq("user_id", userId)
    .eq("project_id", projectId)
    .maybeSingle();

  if (!data) return DEFAULT_RETENTION_DAYS;
  const val = Number((data.value as Record<string, unknown>)?.days ?? DEFAULT_RETENTION_DAYS);
  return Number.isFinite(val) && val > 0 ? val : DEFAULT_RETENTION_DAYS;
}

function computeExpiresAt(createdAt: string, retentionDays: number): string {
  const date = new Date(createdAt);
  date.setDate(date.getDate() + retentionDays);
  return date.toISOString();
}
