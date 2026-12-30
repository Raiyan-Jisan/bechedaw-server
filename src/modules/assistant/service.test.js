import assert from "node:assert/strict";
import test from "node:test";
import {
  extractSearchTerms,
  sanitizeHistory,
} from "./service.js";
import {
  allowAssistantRequest,
  MAX_HISTORY_ITEMS,
  RATE_LIMIT_MAX_REQUESTS,
  RATE_LIMIT_WINDOW_MS,
} from "./model.js";

test("assistant search ignores request filler and returns unique query terms", () => {
  assert.deepEqual(extractSearchTerms("Please find a used camera in Dhaka"), [
    "used",
    "camera",
    "dhaka",
  ]);
});

test("assistant history is bounded to recent, short user and model messages", () => {
  const history = Array.from({ length: MAX_HISTORY_ITEMS + 2 }, (_, index) => ({
    role: index % 2 ? "model" : "user",
    text: `${index}`.repeat(600),
  }));
  const safeHistory = sanitizeHistory(history);
  assert.equal(safeHistory.length, MAX_HISTORY_ITEMS);
  assert.equal(safeHistory[0].parts[0].text.length, 500);
  assert.ok(safeHistory.every((item) => ["user", "model"].includes(item.role)));
});

test("assistant rate limit resets after its fixed time window", () => {
  const ip = "assistant-test-ip";
  const start = 1_000_000;
  for (let count = 0; count < RATE_LIMIT_MAX_REQUESTS; count += 1) {
    assert.equal(allowAssistantRequest(ip, start).allowed, true);
  }
  assert.equal(allowAssistantRequest(ip, start).allowed, false);
  assert.equal(allowAssistantRequest(ip, start + RATE_LIMIT_WINDOW_MS).allowed, true);
});
