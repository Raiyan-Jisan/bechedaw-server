import { getDb } from "../../config/db.js";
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

export async function getMyReview(req, res) {
  if (!isValidObjectId(req.params.orderId)) {
    return res.status(400).json({ message: "Invalid order ID" });
  }
  const db = await getDb();
  const review = await findReviewByOrder(db, req.params.orderId, req.user._id);
  return res.json({ review: review ? serializeReview(review) : null });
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

  const review = {
    orderId,
    listingId: order.listingId,
    buyerId: req.user._id,
    buyerName: req.user.name,
    rating,
    comment,
    createdAt: new Date(),
  };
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
