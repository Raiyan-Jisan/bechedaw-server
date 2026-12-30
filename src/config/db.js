import { MongoClient, ServerApiVersion } from "mongodb";
import { env } from "./env.js";

/**
 * Single MongoClient instance per Node.js process (Section 10 lifecycle).
 * - Cached connection promise reused across all requests and serverless invocations.
 * - Never closed per-request or inside middleware/finally blocks.
 * - If initial connect fails, resets the cached promise ONLY if it is still the active one.
 */
let client = null;
let clientPromise = null;
let dbInstance = null;
let indexesPromise = null;

function getClient() {
  if (!env.mongodbUri) {
    throw new Error("MONGODB_URI environment variable is not set");
  }
  if (!client) {
    client = new MongoClient(env.mongodbUri, {
      serverApi: {
        version: ServerApiVersion.v1,
        strict: true,
        deprecationErrors: true,
      },
    });
  }
  return client;
}

async function ensureIndexes(db) {
  if (!indexesPromise) {
    const currentIndexes = (async () => {
      await Promise.all([
        db.collection("users").createIndex({ role: 1, sellerStatus: 1, isBanned: 1 }),
        db.collection("categories").createIndex({ slug: 1 }, { unique: true }),
        db.collection("categories").createIndex({ name: 1 }),
        db.collection("listings").createIndex({ status: 1, createdAt: -1 }),
        db.collection("listings").createIndex({ categorySlug: 1, status: 1, createdAt: -1 }),
        db.collection("listings").createIndex({ sellerId: 1, createdAt: -1 }),
        db.collection("listings").createIndex({ sellerEmail: 1, createdAt: -1 }),
        db.collection("listings").createIndex({ isRemoved: 1, isDeleted: 1, status: 1, categorySlug: 1, createdAt: -1 }),
        db.collection("orders").createIndex({ buyerId: 1, createdAt: -1 }),
        db.collection("orders").createIndex({ sellerId: 1, createdAt: -1 }),
        db.collection("orders").createIndex({ paymentStatus: 1, status: 1 }),
        db.collection("orders").createIndex(
          { buyerId: 1, listingId: 1 },
          {
            unique: true,
            partialFilterExpression: { status: "pending", paymentStatus: "pending" },
          },
        ),
        db.collection("payments").createIndex({ transactionId: 1 }, { unique: true }),
        db.collection("payments").createIndex({ orderId: 1 }, { unique: true }),
        db.collection("reviews").createIndex({ orderId: 1 }, { unique: true }),
        db.collection("reviews").createIndex({ listingId: 1, createdAt: -1 }),
        db.collection("sellerApplications").createIndex({ userId: 1, status: 1 }),
        db.collection("sellerApplications").createIndex(
          { userId: 1 },
          { unique: true, partialFilterExpression: { status: "pending" } },
        ),
        db.collection("sellerApplications").createIndex({ status: 1, createdAt: -1 }),
        db.collection("notifications").createIndex({ userId: 1, readAt: 1, createdAt: -1 }),
        db.collection("notifications").createIndex(
          { type: 1, relatedId: 1 },
          { unique: true, partialFilterExpression: { relatedId: { $exists: true } } },
        ),
      ]);
    })();

    indexesPromise = currentIndexes;
    currentIndexes.catch(() => {
      if (indexesPromise === currentIndexes) {
        indexesPromise = null;
      }
    });
  }
  return indexesPromise;
}

export async function connectDB() {
  if (dbInstance) {
    return dbInstance;
  }

  if (!clientPromise) {
    const mongoClient = getClient();
    const currentPromise = mongoClient.connect();
    clientPromise = currentPromise;

    currentPromise.catch(() => {
      if (clientPromise === currentPromise) {
        clientPromise = null;
      }
    });
  }

  const connectedClient = await clientPromise;
  const db = connectedClient.db(env.mongodbDatabase);
  await ensureIndexes(db);
  dbInstance = db;
  return dbInstance;
}

export async function getDb() {
  return connectDB();
}

export function startSession() {
  return getClient().startSession();
}

export async function getCollections() {
  const db = await connectDB();
  return {
    users: db.collection("users"),
    categories: db.collection("categories"),
    listings: db.collection("listings"),
    orders: db.collection("orders"),
    payments: db.collection("payments"),
    reviews: db.collection("reviews"),
    sellerApplications: db.collection("sellerApplications"),
    notifications: db.collection("notifications"),
  };
}

/**
 * Only call on graceful shutdown of a persistent Node.js server.
 * Never call inside request handlers, middleware, or finally blocks.
 */
export async function closeDB() {
  if (!client) return;
  const activeClient = client;
  client = null;
  clientPromise = null;
  dbInstance = null;
  indexesPromise = null;
  await activeClient.close();
}
