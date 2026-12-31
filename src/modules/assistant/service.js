import { GoogleGenAI } from "@google/genai";
import { env } from "../../config/env.js";
import { MAX_HISTORY_ITEMS } from "./model.js";

const ai = env.geminiApiKey ? new GoogleGenAI({ apiKey: env.geminiApiKey }) : null;
const stopWords = new Set([
  "about", "after", "also", "and", "any", "are", "available", "buy", "can", "cheap",
  "find", "for", "from", "have", "hello", "help", "hey", "looking", "need", "please",
  "price",   "sell", "show", "some", "that", "the", "there", "this", "under", "want", "what",
  "with", "would", "bdt",
  "in", "at", "near", "dhaka", "chattogram", "chittagong", "sylhet", "khulna",
  "rajshahi", "rangpur", "barisal", "mymensingh", "gazipur", "new", "brand",
  "used", "like", "refurbished",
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
      .filter((term) => !stopWords.has(term) && !/^\d+$/.test(term)),
  )].slice(0, 5);
}

export function redactSensitiveText(text) {
  if (typeof text !== "string") return "";
  return text
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, "[email]")
    .replace(/(?:\+?880|0)?1[3-9]\d{8}\b/g, "[phone]")
    .replace(/\b(?:\d[ -]*?){13,19}\b/g, "[card]")
    .replace(/\b(?:password|passwd|secret|api[_ -]?key|access[_ -]?token|refresh[_ -]?token|authorization|private key)\b\s*(?:is|are|:|=)\s*\S+/gi, "[secret]")
    .replace(/\b(?:bearer\s+[a-z0-9._~-]{12,}|(?:sk|pk|ghp|github_pat)_[a-z0-9_-]{16,}|AIza[0-9a-z_-]{30,})\b/gi, "[secret]");
}

export function parseListingFilters(message) {
  const text = typeof message === "string" ? message.toLowerCase() : "";
  const filters = {};
  const numbers = [...text.matchAll(/(?:৳?\s*)?(\d{1,3}(?:,\d{3}){0,3}|\d{5,7})/g)]
    .map((match) => Number(match[1].replace(/,/g, "")))
    .filter((value) => Number.isSafeInteger(value));
  const compact = text.replace(/,/g, "");
  const toAmount = (value, unit) => {
    const amount = Number(value);
    if (unit === "k" || unit === "thousand") return amount * 1000;
    if (unit === "lakh" || unit === "lac") return amount * 100000;
    return amount;
  };
  const under = compact.match(/(?:under|below|max(?:imum)?|less than)\s+(?:৳\s*)?(\d+(?:\.\d+)?)\s*(k|thousand|lakh|lac)?/);
  const over = compact.match(/(?:over|above|min(?:imum)?|at least|from)\s+(?:৳\s*)?(\d+(?:\.\d+)?)\s*(k|thousand|lakh|lac)?/);
  const between = compact.match(/between\s+(?:৳\s*)?(\d+(?:\.\d+)?)\s*(k|thousand|lakh|lac)?\s+(?:and|to)\s+(?:৳\s*)?(\d+(?:\.\d+)?)\s*(k|thousand|lakh|lac)?/);
  if (between) {
    filters.minPrice = toAmount(between[1], between[2]);
    filters.maxPrice = toAmount(between[3], between[4]);
  } else {
    if (under) filters.maxPrice = toAmount(under[1], under[2]);
    if (over) filters.minPrice = toAmount(over[1], over[2]);
  }

  if (!filters.minPrice && !filters.maxPrice && numbers.length === 1) {
    const around = text.match(/around|about|for\s+(?:৳\s*)?\d+/);
    if (around) filters.maxPrice = numbers[0];
  }
  if (/\b(refurbished)\b/i.test(text)) filters.condition = "refurbished";
  else if (/\blike[- ]new\b/i.test(text)) filters.condition = "like-new";
  else if (/\bused\b/i.test(text)) filters.condition = "used";
  else if (/\bbrand new\b|\bnew\b/i.test(text)) filters.condition = "new";

  const locationMatch = text.match(/\b(?:in|at|near)\s+([a-z][a-z -]{1,30}?)(?=\s+(?:under|below|over|above|with|for|and|$))/);
  if (locationMatch) filters.location = locationMatch[1].trim();
  else {
    const locations = ["dhaka", "chattogram", "chittagong", "sylhet", "khulna", "rajshahi", "rangpur", "barisal", "mymensingh", "gazipur"];
    const location = locations.find((item) => new RegExp(`\\b${item}\\b`, "i").test(text));
    if (location) filters.location = location;
  }
  return filters;
}

export function sanitizeHistory(history) {
  if (!Array.isArray(history)) return [];
  return history.slice(-MAX_HISTORY_ITEMS).flatMap((item) => {
    if (!item || !["user", "model"].includes(item.role) || typeof item.text !== "string") return [];
    const text = containsPrivateMaterial(item.text)
      ? redactSensitiveText(item.text)
      : redactSensitiveText(item.text).slice(0, 500);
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
  const parsed = parseListingFilters(message);
  const and = [
    {
    status: { $in: ["approved", "active"] },
    isRemoved: { $ne: true },
    isDeleted: { $ne: true },
    },
  ];
  if (terms.length > 0) {
    and.push({
      $or: terms.flatMap((term) => {
        const expression = { $regex: escapeRegex(term), $options: "i" };
        return [{ title: expression }, { description: expression }, { categorySlug: expression }];
      }),
    });
  }
  if (parsed.minPrice) and.push({ price: { $gte: parsed.minPrice } });
  if (parsed.maxPrice) and.push({ price: { $lte: parsed.maxPrice } });
  if (parsed.condition) and.push({ condition: parsed.condition });
  if (parsed.location) and.push({ location: { $regex: escapeRegex(parsed.location), $options: "i" } });
  if (and.length === 1 && terms.length === 0) return [];
  const pipeline = [
    { $match: { $and: and } },
    {
      $lookup: {
        from: "users",
        let: { sellerObjectId: { $convert: { input: "$sellerId", to: "objectId", onError: null, onNull: null } } },
        pipeline: [{ $match: { $expr: { $eq: ["$_id", "$$sellerObjectId"] } } }, { $project: { role: 1, sellerStatus: 1, isBanned: 1 } }],
        as: "seller",
      },
    },
    { $unwind: "$seller" },
    { $match: { "seller.role": "seller", "seller.sellerStatus": "approved", "seller.isBanned": { $ne: true } } },
    { $sort: { isFeatured: -1, views: -1, createdAt: -1 } },
    { $limit: 5 },
  ];
  const rows = await db.collection("listings").aggregate(pipeline).toArray();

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
  const safeMessage = redactSensitiveText(message);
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
          "Give accurate platform facts: buyers can browse approved listings, place an order, pay through Stripe, track shipping and delivery, and review delivered paid orders; sellers with approved status can create listings that enter pending review, manage sales and purchases, ship paid confirmed orders, and receive reviews; conditions are new, like-new, used or refurbished; categories and listings are moderated by admins; reviews require a delivered paid order and are limited to one per order.",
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
