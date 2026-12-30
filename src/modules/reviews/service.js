import { collectionName } from "./model.js";

export const getCollection = (db) => db.collection(collectionName);

export async function listListingReviews(db, listingId, page, pageSize) {
  const filter = { listingId };
  const reviews = getCollection(db);
  const [total, rows] = await Promise.all([
    reviews.countDocuments(filter),
    reviews.find(filter, {
      projection: { buyerName: 1, rating: 1, comment: 1, createdAt: 1 },
    }).sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * pageSize).limit(pageSize).toArray(),
  ]);
  return { total, rows };
}

export async function findReviewByOrder(db, orderId, buyerId) {
  return getCollection(db).findOne({ orderId, buyerId });
}

