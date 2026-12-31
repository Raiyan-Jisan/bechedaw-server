import assert from "node:assert/strict";
import test from "node:test";
import {
  containsPrivateMaterial,
  extractSearchTerms,
  parseListingFilters,
  redactSensitiveText,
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

test("assistant parses price, condition and location filters without numeric search terms", () => {
  assert.deepEqual(parseListingFilters("used iPhone under 30,000 BDT in Dhaka"), {
    maxPrice: 30000,
    condition: "used",
    location: "dhaka",
  });
  assert.deepEqual(
    extractSearchTerms("used iPhone under 30,000 BDT in Dhaka"),
    ["used", "iphone", "dhaka"],
  );
  assert.deepEqual(parseListingFilters("new laptop between 40,000 and 60,000"), {
    minPrice: 40000,
    maxPrice: 60000,
    condition: "new",
  });
});

test("assistant redacts contact and secret values while preserving the question", () => {
  const redacted = redactSensitiveText("Email buyer@example.test or call 01712345678 about an iPhone");
  assert.match(redacted, /\[email\]/);
  assert.match(redacted, /\[phone\]/);
  assert.match(redacted, /iPhone/);
});

test("assistant history is bounded to recent, short user and model messages", () => {
  const history = Array.from({ length: MAX_HISTORY_ITEMS + 2 }, (_, index) => ({
    role: index % 2 ? "model" : "user",
    text: `${index}`.repeat(600),
  }));
  const safeHistory = sanitizeHistory(history);
  assert.equal(safeHistory.length, MAX_HISTORY_ITEMS);
  assert.ok(safeHistory[0].parts[0].text.length <= 500);
  assert.ok(safeHistory.every((item) => ["user", "model"].includes(item.role)));
});

test("assistant blocks private material and summarizes rather than forwarding history", () => {
  assert.equal(containsPrivateMaterial("My password is sample-secret"), true);
  assert.equal(containsPrivateMaterial("Find a used bicycle in Dhaka"), false);
  const history = sanitizeHistory([{ role: "user", text: "Contact me at buyer@example.test" }]);
  assert.equal(history[0].parts[0].text, "A previous message was withheld for privacy.");
  assert.doesNotMatch(history[0].parts[0].text, /buyer@example\.test/);
  const safeHistory = sanitizeHistory([{ role: "user", text: "How do I sell a bicycle?" }]);
  assert.equal(safeHistory[0].parts[0].text, "The user is asking about seller setup.");
  assert.doesNotMatch(safeHistory[0].parts[0].text, /bicycle/);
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
