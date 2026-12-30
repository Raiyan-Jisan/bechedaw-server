import assert from "node:assert/strict";
import test from "node:test";
import { listUserNotifications } from "./service.js";

test("notification list and unread count stay scoped to the current account", async () => {
  const filters = [];
  let skipped = 0;
  let limited = 0;
  const collection = {
    countDocuments: async (filter) => {
      filters.push(filter);
      return filter.readAt === null ? 2 : 5;
    },
    find: (filter) => {
      filters.push(filter);
      return {
        sort: () => ({
          skip: (value) => {
            skipped = value;
            return { limit: (size) => {
              limited = size;
              return { toArray: async () => [] };
            } };
          },
        }),
      };
    },
  };
  const db = { collection: (name) => {
    assert.equal(name, "notifications");
    return collection;
  } };

  const result = await listUserNotifications(db, "buyer-123", 2, 8);

  assert.deepEqual(filters, [
    { userId: "buyer-123" },
    { userId: "buyer-123", readAt: null },
    { userId: "buyer-123" },
  ]);
  assert.equal(skipped, 8);
  assert.equal(limited, 8);
  assert.equal(result.total, 5);
  assert.equal(result.unreadCount, 2);
});
