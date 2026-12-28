import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = { id?: string; user_id: string; created_at?: string };
const store = vi.hoisted(() => ({ tables: {} as Record<string, Row[]> }));

// The part of the Supabase client that wipePeekData uses, over arrays.
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    from: (table: string) => {
      const filters: Array<(row: Row) => boolean> = [];
      let remove = false;
      const query = {
        select: () => query,
        delete: () => { remove = true; return query; },
        eq: (col: keyof Row, v: string) => { filters.push((r) => r[col] === v); return query; },
        lt: (col: keyof Row, v: string) => { filters.push((r) => r[col]! < v); return query; },
        gte: (col: keyof Row, v: string) => { filters.push((r) => r[col]! >= v); return query; },
        then: (resolve: (answer: { data: Row[]; count: number; error: null }) => void) => {
          const rows = store.tables[table] ?? [];
          const hit = rows.filter((r) => filters.every((f) => f(r)));
          if (remove) store.tables[table] = rows.filter((r) => !hit.includes(r));
          resolve({ data: hit, count: hit.length, error: null });
        },
      };
      return query;
    },
  }),
}));

process.env.SUPABASE_URL = "http://localhost";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test";

import { SESSION_COOKIE, readSession } from "./session";

const SINCE = new Date("2026-12-10T12:00:00Z");
const BEFORE = "2026-03-01T00:00:00.000Z";
const DURING = "2026-12-10T13:00:00.000Z";
const wipe = async () => (await import("./db")).wipePeekData("u1", SINCE);

describe("Peek slot", () => {
  beforeEach(() => {
    store.tables = {
      products: [{ id: "p1", user_id: "u1", created_at: DURING }, { id: "p2", user_id: "u2", created_at: DURING }],
      shows: [{ id: "s1", user_id: "u1", created_at: DURING }],
      settings: [{ user_id: "u1" }, { user_id: "u2" }],
    };
  });

  it("deletes everything the account made in the peek, and nobody else's data", async () => {
    expect(await wipe()).toEqual(["s1"]); // moshly.io is told that these shows are gone
    expect(store.tables.products.map((r) => r.id)).toEqual(["p2"]);
    expect(store.tables.shows).toEqual([]);
    expect(store.tables.settings).toEqual([{ user_id: "u2" }]);
  });

  it("keeps data from before the peek, and the settings with it", async () => {
    store.tables.shows.push({ id: "old", user_id: "u1", created_at: BEFORE });
    await wipe();
    expect(store.tables.shows.map((r) => r.id)).toEqual(["old"]);
    expect(store.tables.products.map((r) => r.id)).toEqual(["p2"]);
    expect(store.tables.settings).toHaveLength(2);
  });

  it("ends the session when the 24 hours are over", () => {
    const session = (user: object) =>
      readSession({ signedCookies: { [SESSION_COOKIE]: JSON.stringify(user) } } as never);
    expect(session({ id: "u1" })?.id).toBe("u1");
    expect(session({ id: "u1", peekEndsAt: Date.now() + 1000 })?.id).toBe("u1");
    expect(session({ id: "u1", peekEndsAt: Date.now() - 1000 })).toBeNull();
  });
});
