import test from "node:test";
import assert from "node:assert/strict";
import { generateGroundedReply } from "../src/modules/assistant/service.js";

const inventory = [{ id: "a", title: "Yamaha FZ-S", priceBdt: 218000, description: "motorcycle" }];
const clientReturning = (text) => ({ models: { generateContent: async () => ({ text }) } });

test("only listings that exist are returned as cards", async () => {
  const client = clientReturning(JSON.stringify({ reply: "One motorcycle.", listingIds: ["a", "made-up", "a"] }));
  const result = await generateGroundedReply("any motorcycle?", [], inventory, client);
  assert.deepEqual(result.listings.map((item) => item.id), ["a"]);
  assert.equal(result.listings[0].description, undefined);
});

test("an unreadable model answer falls back", async () => {
  assert.equal(await generateGroundedReply("hi", [], inventory, clientReturning("not json")), null);
});

test("a busy model is retried with another one", async () => {
  const used = [];
  const client = {
    models: {
      generateContent: async ({ model }) => {
        used.push(model);
        if (used.length === 1) throw new Error("503 UNAVAILABLE");
        return { text: JSON.stringify({ reply: "Found it.", listingIds: ["a"] }) };
      },
    },
  };
  const result = await generateGroundedReply("any motorcycle?", [], inventory, client);
  assert.equal(result.degraded, false);
  assert.notEqual(used[0], used[1]);
});