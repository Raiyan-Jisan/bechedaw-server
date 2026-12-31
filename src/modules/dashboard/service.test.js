import assert from "node:assert/strict";
import test from "node:test";
import { monthKeys, normalizeSellerStatusTotals } from "./service.js";

test("dashboard chart buckets cover the latest six UTC months across year boundaries", () => {
  assert.deepEqual(monthKeys(new Date("2026-02-14T12:00:00.000Z")), [
    "2025-09",
    "2025-10",
    "2025-11",
    "2025-12",
    "2026-01",
    "2026-02",
  ]);
});

test("admin dashboard normalizes pending and approved seller counts", () => {
  assert.deepEqual(normalizeSellerStatusTotals({
    sellers: 7,
    pendingSellers: 2,
    approvedSellers: 5,
  }), {
    sellers: 7,
    pendingSellers: 2,
    approvedSellers: 5,
  });
  assert.deepEqual(normalizeSellerStatusTotals({}), {
    sellers: 0,
    pendingSellers: 0,
    approvedSellers: 0,
  });
});
