import { beforeEach, expect, it, vi } from "vitest";
import type { SyncItem } from "./db";

type Row = Record<string, unknown>;
const store = vi.hoisted(() => ({ tables: {} as Record<string, Row[]> }));

// The part of the Supabase client that saves rows, over arrays with a unique id.
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    from: (table: string) => {
      const rows = (store.tables[table] ??= []);
      const filters: Array<(row: Row) => boolean> = [];
      let change: Row = {};
      const query = {
        insert: async (row: Row) => {
          if (rows.some((r) => r.id === row.id)) return { error: { code: "23505", message: "duplicate key" } };
          rows.push(row);
          return { error: null };
        },
        update: (row: Row) => { change = row; return query; },
        select: () => query,
        eq: (col: string, v: unknown) => { filters.push((r) => r[col] === v); return query; },
        maybeSingle: async () => ({ data: null, error: null }),
        then: (resolve: (answer: unknown) => void) => {
          const hit = rows.filter((r) => filters.every((f) => f(r)));
          hit.forEach((r) => Object.assign(r, change));
          resolve({ data: hit, error: null });
        },
      };
      return query;
    },
  }),
}));

process.env.SUPABASE_URL = "http://localhost";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test";
const db = await import("./db");

const item = (type: SyncItem["type"], payload: Row): SyncItem =>
  ({ id: "queue-1", projectId: "tour", type, payload: { id: "row", ...payload }, createdAt: "2026-12-27T21:00:00.000Z" });

beforeEach(() => { store.tables = {}; });

it.each([
  ["sale_sessions", db.upsertSession, item("session_end", { repName: "Mallory" })],
  ["tally_batches", db.upsertTallyBatch, item("tally_batch", { status: "voided" })],
  ["stock_adjustments", db.upsertStockAdjustment, item("stock_adjustment", { delta: -99 })],
  ["products", db.upsertProduct, item("product_upsert", { name: "Stolen" })],
  ["shows", db.upsertShow, item("show_upsert", { name: "Stolen" })],
  ["team_members", db.upsertTeamMember, item("team_member_upsert", { name: "Stolen" })],
])("%s: never changes, or takes over, a row of another account", async (table, save, change) => {
  const theirs = { id: "row", user_id: "u1", project_id: "default" };
  store.tables[table] = [{ ...theirs }];
  await expect(save("u2", change)).rejects.toThrow("another account");
  expect(store.tables[table]).toEqual([theirs]);
});

it("creates a sale, then updates it when it is voided", async () => {
  await db.upsertTallyBatch("u1", item("tally_batch", { status: "pending" }));
  await db.upsertTallyBatch("u1", item("tally_batch", { status: "voided" }));
  expect(store.tables.tally_batches).toHaveLength(1);
  expect(store.tables.tally_batches[0]).toMatchObject({ id: "row", user_id: "u1", status: "voided" });
});
