import { expect, it } from "vitest";
import type { SyncQueueItem } from "../client/src/lib/db";
import { latestOfEach } from "../client/src/lib/syncWorker";

const item = (id: string, type: SyncQueueItem["type"], payload: object): SyncQueueItem => ({
  id, projectId: "tour", type, payload, createdAt: "2026-12-26T21:00:00.000Z", attempts: 0, status: "pending",
});

it("sends only the last change of each record, in the place of the first", () => {
  const { latest, replaced } = latestOfEach([
    item("1", "session_start", { id: "s1" }),
    item("2", "tally_batch", { id: "sale1", status: "pending" }),
    item("3", "product_save", { id: "p1" }),
    item("4", "tally_batch", { id: "sale2", status: "pending" }),
    item("5", "tally_batch", { id: "sale1", status: "voided" }),
    item("6", "product_delete", { id: "p1" }),
    item("7", "settings_update", { key: "warehouseName" }),
    item("8", "settings_update", { key: "warehouseEnabled" }),
    item("9", "session_end", { id: "s1" }),
  ]);
  expect(latest.map((i) => i.id)).toEqual(["9", "5", "6", "4", "7", "8"]);
  expect(replaced.map((i) => i.id).sort()).toEqual(["1", "2", "3"]);
});

it("keeps every stock move, and the counts queued before stock moves existed", () => {
  const { latest } = latestOfEach([
    item("1", "product_upsert", { id: "p1" }),
    item("2", "stock_move", { productId: "p1" }),
    item("3", "product_save", { id: "p1", name: "old" }),
    item("4", "stock_move", { productId: "p1" }),
    item("5", "product_save", { id: "p1", name: "new" }),
  ]);
  expect(latest.map((i) => i.id)).toEqual(["1", "2", "5", "4"]);
});

it("does not send a product again after it is deleted", () => {
  const { latest } = latestOfEach([
    item("1", "product_upsert", { id: "p1" }),
    item("2", "product_save", { id: "p1" }),
    item("3", "product_delete", { id: "p1" }),
  ]);
  expect(latest.map((i) => i.id)).toEqual(["3"]);
});
