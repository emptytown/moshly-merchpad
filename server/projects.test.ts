import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const store = vi.hoisted(() => ({ tables: {} as Record<string, Row[]>, broken: "" }));

// The part of the Supabase client that these queries use, over arrays. Like the real one, it
// never answers more than 1000 rows.
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    from: (table: string) => {
      const filters: Array<(row: Row) => boolean> = [];
      let window: [number, number] = [0, 999];
      const query = {
        select: () => query,
        order: () => query,
        eq: (col: string, v: unknown) => { filters.push((r) => r[col] === v); return query; },
        in: (col: string, v: unknown[]) => { filters.push((r) => v.includes(r[col])); return query; },
        range: (from: number, to: number) => { window = [from, Math.min(to, from + 999)]; return query; },
        then: (resolve: (answer: unknown) => void) => {
          if (table === store.broken) return resolve({ data: null, error: { message: "down" } });
          const rows = (store.tables[table] ?? []).filter((r) => filters.every((f) => f(r)));
          resolve({ data: rows.slice(window[0], window[1] + 1), error: null });
        },
      };
      return query;
    },
  }),
}));

process.env.SUPABASE_URL = "http://localhost";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test";
const db = await import("./db");

describe("a new device", () => {
  beforeEach(() => {
    store.broken = "";
    store.tables = {
      products: [
        { id: "p1", user_id: "u1", project_id: "default" },
        { id: "p2", user_id: "u1", project_id: "tour" },
        { id: "p3", user_id: "u2", project_id: "other" },
      ],
      shows: [{ id: "s1", user_id: "u1", project_id: "festival" }],
      settings: [
        { user_id: "u1", project_id: "tour", key: "project", value: { name: "Summer tour" } },
        { user_id: "u1", project_id: "tour", key: "warehouseName", value: "Van" },
      ],
    };
  });

  it("gets every project of the account, named or not, and nobody else's", async () => {
    expect(await db.listProjects("u1")).toEqual([
      { id: "default", info: null },
      { id: "tour", info: { name: "Summer tour" } },
      { id: "festival", info: null },
    ]);
  });

  it("gets more than one page of sales", async () => {
    store.tables.tally_batches = Array.from({ length: 2300 }, (_, i) => ({ id: `b${i}`, user_id: "u1", project_id: "tour" }));
    expect((await db.restoreProject("u1", "tour")).tallyBatches).toHaveLength(2300);
  });

  it("gets an error, not half a project, when a table cannot be read", async () => {
    store.broken = "shows";
    await expect(db.restoreProject("u1", "tour")).rejects.toThrow("shows");
  });
});

it("tells whose rows a device holds", async () => {
  store.broken = "";
  store.tables = { products: [{ id: "a", user_id: "u1" }, { id: "b", user_id: "u2" }], shows: [{ id: "c", user_id: "u2" }] };
  expect(await db.countOwners("u1", ["a", "b", "c", "never-sent"])).toEqual({ mine: 1, others: 2 });
});
