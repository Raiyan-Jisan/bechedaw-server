import { getDb } from "../../config/db.js";
import { env } from "../../config/env.js";
import {
  MAX_HISTORY_ITEMS,
  MAX_MESSAGE_LENGTH,
  allowAssistantRequest,
} from "./model.js";
import { findMatchingListings, generateAssistantReply } from "./service.js";

export async function chat(req, res) {
  const limit = allowAssistantRequest(req.ip);
  if (!limit.allowed) {
    res.set("Retry-After", String(limit.retryAfterSeconds));
    return res.status(429).json({ message: "Too many assistant requests. Please try again in a few minutes." });
  }
  const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
  if (!message) return res.status(400).json({ message: "A message is required" });
  if (message.length > MAX_MESSAGE_LENGTH) {
    return res.status(413).json({ message: `Messages cannot exceed ${MAX_MESSAGE_LENGTH} characters` });
  }
  if (req.body?.history !== undefined && !Array.isArray(req.body.history)) {
    return res.status(400).json({ message: "Conversation history must be a list" });
  }

  const history = Array.isArray(req.body?.history)
    ? req.body.history.slice(-MAX_HISTORY_ITEMS)
    : [];
  const db = await getDb();
  const listings = await findMatchingListings(db, message, env.clientUrl);
  const reply = await generateAssistantReply(message, history, listings);
  return res.json({ ...reply, listings });
}
