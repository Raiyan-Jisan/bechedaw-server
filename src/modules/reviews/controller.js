import { getDb } from "../../config/db.js";
import { ObjectId } from "mongodb";
import { cleanString, isValidObjectId } from "../../utils/validators.js";
import { findOrder } from "../orders/service.js";
import {
  findReviewByOrder,
  getCollection,
  listListingReviews,
} from "./service.js";

function parsePage(query) {
  const pageText = query.page === undefined ? "1" : String(query.page);
  const limitText = query.limit === undefined ? "8" : String(query.limit);
  if (!/^[1-9]\d*$/.test(pageText) || !/^[1-9]\d*$/.test(limitText)) {
    return { error: "Page and limit must be positive integers" };
  }
  const page = Number(pageText);
  const pageSize = Number(limitText);
  if (!Number.isSafeInteger(page) || !Number.isSafeInteger(pageSize) || pageSize > 50) {
    return { error: "Page must be valid and limit cannot exceed 50" };
  }
  return { page, pageSize };
}

function serializeReview(review) {
  return {
    _id: review._id.toString(),
    orderId: review.orderId,
    listingId: review.listingId,
    buyerName: review.buyerName || "Buyer",
    rating: review.rating,
    comment: review.comment || "",
    createdAt: review.createdAt || null,
  };
}

export async function getListingReviews(req, res) {
  if (!isValidObjectId(req.params.listingId)) {
    return res.status(400).json({ message: "Invalid listing ID" });
  }
  const pagination = parsePage(req.query);
  if (pagination.error) return res.status(400).json({ message: pagination.error });
  const db = await getDb();
  const { total, rows } = await listListingReviews(
    db,
    req.params.listingId,
    pagination.page,
    pagination.pageSize,
  );
  return res.json({
    reviews: rows.map(serializeReview),
    page: pagination.page,
    totalPages: Math.ceil(total / pagination.pageSize),
    total,
    pageSize: pagination.pageSize,
  });
}

export async function getFeaturedReviews(_req, res) {
  const db = await getDb();
  const rows = await getCollection(db).aggregate([
    { $match: { comment: { $type: "string", $ne: "" } } },
    {
      $lookup: {
        from: "listings",
        let: { listingObjectId: { $convert: { input: "$listingId", to: "objectId", onError: null, onNull: null } } },
        pipeline: [
          { $match: { $expr: { $and: [
            { $eq: ["$_id", "$$listingObjectId"] },
            { $in: ["$status", ["approved", "active"]] },
            { $ne: ["$isRemoved", true] },
            { $ne: ["$isDeleted", true] },
          ] } } },
          { $project: { title: 1, sellerId: 1 } },
        ],
        as: "listing",
      },
    },
    { $unwind: "$listing" },
    {
      $lookup: {
        from: "users",
        let: { sellerObjectId: { $convert: { input: "$listing.sellerId", to: "objectId", onError: null, onNull: null } } },
        pipeline: [{ $match: { $expr: { $eq: ["$_id", "$$sellerObjectId"] } } }, { $project: { role: 1, sellerStatus: 1, isBanned: 1 } }],
        as: "seller",
      },
    },
    { $unwind: "$seller" },
    { $match: { "seller.role": "seller", "seller.sellerStatus": "approved", "seller.isBanned": { $ne: true } } },
    { $sort: { createdAt: -1, _id: -1 } },
    { $limit: 3 },
    { $project: {
      buyerName: { $ifNull: ["$buyerName", "Buyer"] },
      rating: 1,
      comment: 1,
      listingTitle: "$listing.title",
      createdAt: 1,
    } },
  ]).toArray();
  return res.json({
    reviews: rows.map((review) => ({ ...review, _id: review._id.toString() })),
  });
}

export async function getMyReview(req, res) {
  if (!isValidObjectId(req.params.orderId)) {
    return res.status(400).json({ message: "Invalid order ID" });
  }
  const db = await getDb();
  const review = await findReviewByOrder(db, req.params.orderId, req.user._id);
  return res.json({ review: review ? serializeReview(review) : null });
}

export async function listMyReviews(req, res) {
  const pagination = parsePage(req.query);
  if (pagination.error) return res.status(400).json({ message: pagination.error });
  const db = await getDb();
  const reviews = getCollection(db);
  const filter = { buyerId: req.user._id };
  const [total, rows] = await Promise.all([
    reviews.countDocuments(filter),
    reviews.find(filter).sort({ createdAt: -1, _id: -1 })
      .skip((pagination.page - 1) * pagination.pageSize).limit(pagination.pageSize).toArray(),
  ]);
  return res.json({
    reviews: rows.map(serializeReview),
    page: pagination.page,
    totalPages: Math.ceil(total / pagination.pageSize),
    total,
    pageSize: pagination.pageSize,
  });
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function listAdminReviews(req, res) {
  const pagination = parsePage(req.query);
  if (pagination.error) return res.status(400).json({ message: pagination.error });
  const ratingText = cleanString(req.query.rating, 1);
  const search = cleanString(req.query.search, 100);
  const match = {};
  if (ratingText && ratingText !== "all") {
    const rating = Number(ratingText);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ message: "Rating must be between 1 and 5" });
    }
    match.rating = rating;
  }
  const pipeline = [
    { $match: match },
    {
      $lookup: {
        from: "listings",
        let: { listingObjectId: { $convert: { input: "$listingId", to: "objectId", onError: null, onNull: null } } },
        pipeline: [
          { $match: { $expr: { $eq: ["$_id", "$$listingObjectId"] } } },
          { $project: { title: 1 } },
        ],
        as: "listing",
      },
    },
    { $unwind: { path: "$listing", preserveNullAndEmptyArrays: true } },
  ];
  if (search) {
    const expression = new RegExp(escapeRegex(search), "i");
    pipeline.push({
      $match: {
        $or: [
          { buyerName: expression },
          { comment: expression },
          { listingId: expression },
          { orderId: expression },
          { "listing.title": expression },
        ],
      },
    });
  }
  pipeline.push({
    $facet: {
      metadata: [{ $count: "total" }],
      reviews: [
        { $sort: { createdAt: -1, _id: -1 } },
        { $skip: (pagination.page - 1) * pagination.pageSize },
        { $limit: pagination.pageSize },
        { $project: {
          _id: 1,
          orderId: 1,
          listingId: 1,
          listingTitle: "$listing.title",
          buyerName: 1,
          rating: 1,
          comment: 1,
          createdAt: 1,
        } },
      ],
    },
  });
  const db = await getDb();
  const [result = { metadata: [], reviews: [] }] = await getCollection(db).aggregate(pipeline).toArray();
  const total = result.metadata[0]?.total || 0;
  return res.json({
    reviews: result.reviews.map((review) => ({ ...review, _id: review._id.toString() })),
    page: pagination.page,
    totalPages: Math.ceil(total / pagination.pageSize),
    total,
    pageSize: pagination.pageSize,
  });
}

export async function removeAdminReview(req, res) {
  if (!isValidObjectId(req.params.id)) return res.status(404).json({ message: "Review not found" });
  const db = await getDb();
  const result = await getCollection(db).deleteOne({ _id: new ObjectId(req.params.id) });
  if (result.deletedCount !== 1) return res.status(404).json({ message: "Review not found" });
  return res.json({ message: "Review removed" });
}

export function buildReviewRecord(order, user, rating, comment, createdAt = new Date()) {
  return {
    orderId: order._id.toString(),
    listingId: order.listingId,
    sellerId: order.sellerId,
    buyerId: user._id,
    buyerName: user.name,
    rating,
    comment,
    createdAt,
  };
}

export async function createReview(req, res) {
  const orderId = cleanString(req.body?.orderId, 24);
  const rating = Number(req.body?.rating);
  const comment = cleanString(req.body?.comment, 1000);
  if (!isValidObjectId(orderId)) return res.status(400).json({ message: "A valid order ID is required" });
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ message: "Rating must be a whole number from 1 to 5" });
  }
  if (req.body?.comment !== undefined && comment.length < 5) {
    return res.status(400).json({ message: "Review comments must be at least 5 characters" });
  }

  const db = await getDb();
  const order = await findOrder(db, orderId);
  if (!order || order.buyerId !== req.user._id) {
    return res.status(404).json({ message: "Order not found" });
  }
  if (order.status !== "delivered" || order.paymentStatus !== "paid") {
    return res.status(409).json({ message: "Reviews are available only for delivered, paid orders" });
  }

  const review = buildReviewRecord(order, req.user, rating, comment);
  try {
    const result = await getCollection(db).insertOne(review);
    return res.status(201).json({
      message: "Review submitted",
      review: serializeReview({ ...review, _id: result.insertedId }),
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({ message: "You have already reviewed this order" });
    }
    throw error;
  }
}
