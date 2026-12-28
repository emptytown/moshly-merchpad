import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const store = vi.hoisted(() => ({ tables: {} as Record<string, Row[]> }));

// The part of the Supabase client that these queries use, over arrays.
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    from: (table: string) => {
      const filters: Array<(row: Row) => boolean> = [];
      const rows = () => (store.tables[table] ??= []);
      let run = () => rows().filter((r) => filters.every((f) => f(r)));
      const query = {
        select: () => query,
        eq: (col: string, v: unknown) => { filters.push((r) => r[col] === v); return query; },
        insert: (row: Row) => { run = () => { rows().push(row); return []; }; return query; },
        upsert: (row: Row) => {
          run = () => {
            store.tables[table] = [...rows().filter((r) => !["key", "user_id", "project_id"].every((k) => r[k] === row[k])), row];
            return [];
          };
          return query;
        },
        delete: () => {
          run = () => { store.tables[table] = rows().filter((r) => !filters.every((f) => f(r))); return []; };
          return query;
        },
        then: (resolve: (answer: unknown) => void) => resolve({ data: run(), error: null }),
      };
      return query;
    },
  }),
}));

process.env.SUPABASE_URL = "http://localhost";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test";
const db = await import("./db");

const save = (userId: string, id: string) => db.upsertShow(userId, {
  id: "q1", projectId: "default", type: "show_upsert", createdAt: "2026-12-28T10:00:00Z",
  payload: { id, name: "Porto", venue: "Hard Club", date: "2027-01-10", status: "upcoming" },
} as never);

describe("a show deleted in Moshly", () => {
  beforeEach(() => {
    store.tables = {
      shows: [
        { id: "s1", user_id: "u1", project_id: "default" }, { id: "s2", user_id: "u1", project_id: "default" },
        { id: "s3", user_id: "u2", project_id: "default" },
      ],
      sale_sessions: [{ id: "x1", user_id: "u1", show_id: "s1" }],
      products: [{ id: "p1", user_id: "u1", variants: [{ stock: 4 }] }],
    };
  });

  it("leaves MerchPad, and its sales and the stock stay", async () => {
    const before = structuredClone(store.tables);
    await db.deleteMoshlyShow("u1", "s1");
    expect(store.tables.shows.map((s) => s.id)).toEqual(["s2", "s3"]);
    expect(store.tables.sale_sessions).toEqual(before.sale_sessions);
    expect(store.tables.products).toEqual(before.products);
    expect(await db.deletedShows("u1", "default")).toEqual(["s1"]);
  });

  it("is not brought back by a phone that didn't know yet", async () => {
    await db.deleteMoshlyShow("u1", "s1");
    await save("u1", "s1");
    await save("u1", "s4");
    expect(store.tables.shows.map((s) => s.id)).toEqual(["s2", "s3", "s4"]);
  });

  it("never touches another account's show", async () => {
    await db.deleteMoshlyShow("u1", "s3");
    expect(store.tables.shows).toHaveLength(3);
    expect(await db.deletedShows("u1", "default")).toEqual([]);
  });
});
