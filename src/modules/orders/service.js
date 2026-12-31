import { ObjectId } from "mongodb";
import { collectionName } from "./model.js";

export const getCollection = (db) => db.collection(collectionName);

export function serializeOrder(order, reviewed = false) {
  return {
    _id: order._id.toString(),
    buyerId: order.buyerId,
    buyerName: order.buyerName || "",
    buyerEmail: order.buyerEmail || "",
    sellerId: order.sellerId,
    sellerName: order.sellerName || "",
    sellerEmail: order.sellerEmail || "",
    listingId: order.listingId,
    listingTitle: order.listingTitle || "",
    listingImage: order.listingImage || "",
    priceBdt: order.priceBdt,
    shippingAddress: order.shippingAddress,
    status: order.status,
    paymentStatus: order.paymentStatus,
    createdAt: order.createdAt || null,
    updatedAt: order.updatedAt || null,
    shippedAt: order.shippedAt || null,
    deliveredAt: order.deliveredAt || null,
    refundedAt: order.refundedAt || null,
    cancelledAt: order.status === "cancelled" ? order.updatedAt || null : null,
    reviewed,
  };
}

export async function listOrders(db, filter, page, pageSize) {
  const orders = getCollection(db);
  const [total, rows] = await Promise.all([
    orders.countDocuments(filter),
    orders.find(filter).sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * pageSize).limit(pageSize).toArray(),
  ]);
  const orderIds = rows.map((order) => order._id.toString());
  const reviews = orderIds.length
    ? await db.collection("reviews").find(
      { orderId: { $in: orderIds } },
      { projection: { orderId: 1 } },
    ).toArray()
    : [];
  const reviewedIds = new Set(reviews.map((review) => review.orderId));
  return { total, rows: rows.map((order) => serializeOrder(order, reviewedIds.has(order._id.toString()))) };
}

export async function findOrder(db, id) {
  if (!ObjectId.isValid(id)) return null;
  return getCollection(db).findOne({ _id: new ObjectId(id) });
}

export async function ensureNotification(db, userId, type, relatedId, title, message, createdAt) {
  if (!userId) return;
  return db.collection("notifications").updateOne(
    { type, relatedId },
    {
      $setOnInsert: {
        userId,
        type,
        relatedId,
        title,
        message,
        readAt: null,
        createdAt,
      },
    },
    { upsert: true },
  );
}

export async function notifyOrderStatusChange(db, order, status, changedAt) {
  const statusText = status === "shipped"
    ? "shipped"
    : status === "delivered"
      ? "delivered"
      : status === "refunded"
        ? "refunded"
        : status === "cancelled"
          ? "cancelled"
        : "confirmed";
  const recipients = [
    { userId: order.buyerId, audience: "buyer" },
    { userId: order.sellerId, audience: "seller" },
  ];
  await Promise.all(recipients.map(({ userId, audience }) => ensureNotification(
    db,
    userId,
    "order_status_changed",
    `${order._id.toString()}:${status}:${audience}`,
    "Order status updated",
    `Your order for "${order.listingTitle}" is now ${statusText}.`,
    changedAt,
  )));
}

export async function notifySellerOfNewOrder(db, order, createdAt) {
  return ensureNotification(
    db,
    order.sellerId,
    "new_order",
    order._id.toString(),
    "New order placed",
    `A buyer started checkout for "${order.listingTitle}".`,
    createdAt,
  );
}

export async function notifyBuyerOfPayment(db, order, createdAt) {
  return ensureNotification(
    db,
    order.buyerId,
    "payment_success",
    order._id.toString(),
    "Payment successful",
    `Your payment for "${order.listingTitle}" was received.`,
    createdAt,
  );
}
