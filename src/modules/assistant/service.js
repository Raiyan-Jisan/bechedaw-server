import { GoogleGenAI } from "@google/genai";
import { env } from "../../config/env.js";
import { MAX_HISTORY_ITEMS } from "./model.js";

const ai = env.geminiApiKey ? new GoogleGenAI({ apiKey: env.geminiApiKey }) : null;
const stopWords = new Set([
  "about", "after", "also", "and", "any", "are", "available", "buy", "can", "cheap",
  "find", "for", "from", "have", "hello", "help", "hey", "looking", "need", "please",
  "price", "sell", "show", "some", "that", "the", "there", "this", "want", "what",
  "with", "would",
]);

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function containsPrivateMaterial(text) {
  return /\b(?:password|passwd|secret|api[_ -]?key|access[_ -]?token|refresh[_ -]?token|authorization|private key)\b\s*(?:is|are|:|=)\s*\S+/i.test(text) ||
    /\b(?:bearer\s+[a-z0-9._~-]{12,}|(?:sk|pk|ghp|github_pat)_[a-z0-9_-]{16,}|AIza[0-9a-z_-]{30,})\b/i.test(text) ||
    /[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(text) ||
    /(?:\+?88)?0?1[3-9]\d(?:[\s-]?\d){8}\b/.test(text) ||
    /\b(?:\d[ -]*?){13,19}\b/.test(text) ||
    /```|<script\b|\bfunction\s+\w+\s*\(|\bconst\s+\w+\s*=|=>/.test(text);
}

export function extractSearchTerms(message) {
  return [...new Set(
    (message.toLowerCase().match(/[a-z0-9]{3,}/g) || [])
      .filter((term) => !stopWords.has(term)),
  )].slice(0, 5);
}

export function sanitizeHistory(history) {
  if (!Array.isArray(history)) return [];
  return history.slice(-MAX_HISTORY_ITEMS).flatMap((item) => {
    if (!item || !["user", "model"].includes(item.role) || typeof item.text !== "string") return [];
    const text = containsPrivateMaterial(item.text)
      ? "A previous message was withheld for privacy."
      : summarizeForModel(item.text, []);
    return text ? [{ role: item.role, parts: [{ text }] }] : [];
  });
}

function safePublicText(value) {
  if (typeof value !== "string") return "";
  return containsPrivateMaterial(value) ? "[content withheld]" : value.slice(0, 120);
}

function summarizeForModel(text, listings) {
  const topics = [];
  if (/\b(sell|seller|selling|business|application|apply)\b/i.test(text)) topics.push("seller setup");
  if (/\b(buy|buyer|purchase|checkout|order|payment|pay|refund)\b/i.test(text)) topics.push("buying, orders, or payments");
  if (/\b(ship|shipping|delivery|deliver|track)\b/i.test(text)) topics.push("shipping and delivery");
  if (/\b(review|rating|wishlist|saved)\b/i.test(text)) topics.push("reviews or saved listings");
  if (/\b(account|sign.?in|password)\b/i.test(text)) topics.push("account help");

  const publicWords = new Set(
    listings.flatMap((listing) => [listing.title, listing.category, listing.condition, listing.location])
      .join(" ").toLowerCase().match(/[a-z]{3,}/g) || [],
  );
  const itemTerms = [...new Set(extractSearchTerms(text).filter((term) => publicWords.has(term)))].slice(0, 5);
  if (itemTerms.length) topics.push(`listing search terms: ${itemTerms.join(", ")}`);
  return topics.length ? `The user is asking about ${topics.join("; ")}.` : "The user is asking for general Bechedaw marketplace guidance.";
}

export async function findMatchingListings(db, message) {
  const terms = extractSearchTerms(message);
  if (terms.length === 0) return [];
  const matches = terms.flatMap((term) => {
    const expression = { $regex: escapeRegex(term), $options: "i" };
    return [
      { title: expression },
      { description: expression },
      { categorySlug: expression },
      { location: expression },
    ];
  });
  const rows = await db.collection("listings").find({
    status: { $in: ["approved", "active"] },
    isRemoved: { $ne: true },
    isDeleted: { $ne: true },
    $or: matches,
  }, {
    projection: { title: 1, price: 1, categorySlug: 1, condition: 1, location: 1, images: 1, image: 1 },
  }).sort({ isFeatured: -1, views: -1, createdAt: -1 }).limit(5).toArray();

  return rows.map((listing) => ({
    id: listing._id.toString(),
    title: listing.title || "",
    priceBdt: listing.price,
    category: listing.categorySlug || "",
    condition: listing.condition || "",
    location: listing.location || "",
    image: Array.isArray(listing.images) ? listing.images[0] || "" : listing.image || "",
  }));
}

export async function generateAssistantReply(message, history, listings) {
  const fallbackMessage = listings.length
    ? "I'm having trouble replying right now, but I found these matching listings for you. Their details below come directly from Bechedaw."
    : "I'm having trouble replying right now. Try a more specific item or browse Bechedaw listings.";
  if (!ai) return { message: fallbackMessage, degraded: true };
  if (containsPrivateMaterial(message)) {
    return {
      message: "For your safety, please don’t share passwords, payment details, contact information, or code here. I can still help you find marketplace items or explain how Bechedaw works.",
      degraded: false,
    };
  }

  const safeMessage = summarizeForModel(message, listings);
  const verifiedInventory = JSON.stringify(listings.map(({ title, priceBdt, category, condition, location }) => ({
    title: safePublicText(title),
    priceBdt,
    category: safePublicText(category),
    condition: safePublicText(condition),
    location: safePublicText(location),
  })));
  const contents = [
    ...sanitizeHistory(history),
    {
      role: "user",
      parts: [{
        text: `User message: ${safeMessage}\nVerified matching listings from Bechedaw: ${verifiedInventory}`,
      }],
    },
  ];
  try {
    const response = await ai.models.generateContent({
      model: env.geminiModel,
      contents,
      config: {
        temperature: 0.2,
        systemInstruction: [
          "You are the friendly Bechedaw marketplace assistant for buyers and sellers in Bangladesh.",
          "Use only the verified listing records supplied with the current request when discussing Bechedaw inventory.",
          "Never invent or guess a listing, its title, price, condition, location, stock, or availability.",
          "Do not repeat listing titles, prices, conditions, locations, or availability in your reply; verified listing cards are shown separately.",
          "If matching records exist, briefly acknowledge the search and direct the user to the verified cards below.",
          "If there are no matching records, say that you could not find a matching listing and suggest trying another search.",
          "Keep replies brief, warm, and useful. Do not claim to have performed account actions or contacted support.",
        ].join(" "),
      },
    });
    const reply = response.text?.trim();
    if (!reply) throw new Error("Gemini returned an empty response");
    return { message: reply, degraded: false };
  } catch (error) {
    console.error("Gemini assistant generation failed:", error);
    return { message: fallbackMessage, degraded: true };
  }
}
