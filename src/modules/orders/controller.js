import { ObjectId } from "mongodb";
import { getDb } from "../../config/db.js";
import { getStripe } from "../../config/stripe.js";
import { cleanString, isValidObjectId } from "../../utils/validators.js";
import {
  findOrder,
  getCollection,
  listOrders,
  notifySellerOfNewOrder,
  notifyOrderStatusChange,
  serializeOrder,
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

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function parseShippingAddress(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { error: "A shipping address is required" };
  }
  const address = {
    recipientName: cleanString(value.recipientName, 80),
    phone: cleanString(value.phone, 30),
    address: cleanString(value.address, 300),
    city: cleanString(value.city, 80),
    postalCode: cleanString(value.postalCode, 20),
  };
  if (address.recipientName.length < 2) return { error: "Recipient name must be at least 2 characters" };
  if (address.phone.length < 6) return { error: "Enter a valid phone number" };
  if (address.address.length < 5) return { error: "Street address must be at least 5 characters" };
  if (address.city.length < 2) return { error: "City must be at least 2 characters" };
  if (address.postalCode.length < 2) return { error: "Postal code must be at least 2 characters" };
  return { address };
}

function isBuyerOrder(order, user) {
  return ["user", "seller"].includes(user.role) && order.buyerId === user._id;
}

function isSellerOrder(order, user) {
  return user.role === "seller" &&
    user.sellerStatus === "approved" &&
    order.sellerId === user._id;
}

export function getOrderRelationField(order, user) {
  if (order.buyerId === user._id) return "buyerId";
  if (order.sellerId === user._id) return "sellerId";
  return null;
}

export function canCancelCheckoutSession(session) {
  if (!session) return true;
  if (session.status === "complete" && session.payment_status === "paid") return false;
  return session.status === "open" || session.status === "expired";
}

export async function isSellerEligible(db, sellerId) {
  if (!sellerId) return false;
  const seller = await db.collection("users").findOne(
    isValidObjectId(sellerId)
      ? { _id: new ObjectId(sellerId) }
      : { id: sellerId },
    { projection: { role: 1, sellerStatus: 1, isBanned: 1 } },
  );
  return Boolean(seller &&
    seller.role === "seller" &&
    seller.sellerStatus === "approved" &&
    seller.isBanned !== true);
}

function orderPageResponse(res, result, page, pageSize) {
  return res.json({
    orders: result.rows,
    page,
    totalPages: Math.ceil(result.total / pageSize),
    total: result.total,
    pageSize,
  });
}

export async function createOrder(req, res) {
  const listingId = cleanString(req.body?.listingId, 24);
  if (!isValidObjectId(listingId)) {
    return res.status(400).json({ message: "A valid listing ID is required" });
  }
  const { address: shippingAddress, error } = parseShippingAddress(req.body?.shippingAddress);
  if (error) return res.status(400).json({ message: error });

  const db = await getDb();
  const listing = await db.collection("listings").findOne({
    _id: new ObjectId(listingId),
    status: { $in: ["approved", "active"] },
    isRemoved: { $ne: true },
    isDeleted: { $ne: true },
  });
  if (!listing) return res.status(409).json({ message: "This listing is no longer available" });
  if (!await isSellerEligible(db, listing.sellerId)) {
    return res.status(409).json({ message: "This listing seller is not currently eligible to sell" });
  }
  if (listing.sellerId === req.user._id || listing.sellerEmail === req.user.email) {
    return res.status(403).json({ message: "You cannot buy your own listing" });
  }
  if (!Number.isSafeInteger(listing.price) || listing.price < 1) {
    return res.status(409).json({ message: "This listing has an invalid price" });
  }

  const orders = getCollection(db);
  const orderFilter = {
    buyerId: req.user._id,
    listingId,
    status: "pending",
    paymentStatus: "pending",
  };
  const existing = await orders.findOne(orderFilter);
  if (existing) {
    await orders.updateOne(
      { _id: existing._id, ...orderFilter },
      { $set: { shippingAddress, updatedAt: new Date() } },
    );
    const updated = await orders.findOne({ _id: existing._id });
    await notifySellerOfNewOrder(db, updated, updated.createdAt || new Date());
    return res.json({ message: "Existing checkout order reused", order: serializeOrder(updated) });
  }

  const now = new Date();
  const order = {
    buyerId: req.user._id,
    buyerName: req.user.name,
    buyerEmail: req.user.email,
    sellerId: listing.sellerId,
    sellerName: listing.sellerName || "",
    sellerEmail: listing.sellerEmail || "",
    listingId,
    listingTitle: listing.title,
    listingImage: Array.isArray(listing.images) ? listing.images[0] || "" : listing.image || "",
    priceBdt: listing.price,
    shippingAddress,
    status: "pending",
    paymentStatus: "pending",
    createdAt: now,
    updatedAt: now,
  };

  try {
    const result = await orders.insertOne(order);
    const createdOrder = { ...order, _id: result.insertedId };
    await notifySellerOfNewOrder(db, createdOrder, now);
    return res.status(201).json({
      message: "Order created",
      order: serializeOrder(createdOrder),
    });
  } catch (insertError) {
    if (insertError?.code !== 11000) throw insertError;
    const retry = await orders.findOne(orderFilter);
    if (!retry) throw insertError;
    await orders.updateOne(
      { _id: retry._id, ...orderFilter },
      { $set: { shippingAddress, updatedAt: new Date() } },
    );
    const updated = await orders.findOne({ _id: retry._id });
    await notifySellerOfNewOrder(db, updated, updated.createdAt || new Date());
    return res.json({ message: "Existing checkout order reused", order: serializeOrder(updated) });
  }
}

export async function listBuyerOrders(req, res) {
  const pagination = parsePage(req.query);
  if (pagination.error) return res.status(400).json({ message: pagination.error });
  const db = await getDb();
  const result = await listOrders(db, { buyerId: req.user._id }, pagination.page, pagination.pageSize);
  return orderPageResponse(res, result, pagination.page, pagination.pageSize);
}

export async function listSellerOrders(req, res) {
  const pagination = parsePage(req.query);
  if (pagination.error) return res.status(400).json({ message: pagination.error });
  const db = await getDb();
  const result = await listOrders(db, { sellerId: req.user._id }, pagination.page, pagination.pageSize);
  return orderPageResponse(res, result, pagination.page, pagination.pageSize);
}

export async function listAdminOrders(req, res) {
  const pagination = parsePage(req.query);
  if (pagination.error) return res.status(400).json({ message: pagination.error });
  const filter = {};
  const status = cleanString(req.query.status, 20);
  const paymentStatus = cleanString(req.query.paymentStatus, 20);
  if (status && status !== "all") {
    if (!["pending", "confirmed", "shipped", "delivered", "refunded", "cancelled"].includes(status)) {
      return res.status(400).json({ message: "Invalid order status" });
    }
    filter.status = status;
  }
  if (paymentStatus && paymentStatus !== "all") {
    if (!["pending", "paid", "refunded", "failed"].includes(paymentStatus)) {
      return res.status(400).json({ message: "Invalid payment status" });
    }
    filter.paymentStatus = paymentStatus;
  }
  const search = cleanString(req.query.search, 100);
  if (search) {
    if (isValidObjectId(search)) filter._id = new ObjectId(search);
    else {
    const expression = new RegExp(escapeRegex(search), "i");
    filter.$or = [
      { listingTitle: expression },
      { buyerName: expression },
      { buyerEmail: expression },
      { sellerName: expression },
      { sellerEmail: expression },
    ];
    }
  }
  if (req.query.dateFrom || req.query.dateTo) {
    filter.createdAt = {};
    if (req.query.dateFrom) {
      const date = new Date(cleanString(req.query.dateFrom, 20));
      if (!Number.isNaN(date.getTime())) filter.createdAt.$gte = date;
    }
    if (req.query.dateTo) {
      const date = new Date(cleanString(req.query.dateTo, 20));
      if (!Number.isNaN(date.getTime())) {
        date.setUTCHours(23, 59, 59, 999);
        filter.createdAt.$lte = date;
      }
    }
  }
  const db = await getDb();
  const result = await listOrders(db, filter, pagination.page, pagination.pageSize);
  return orderPageResponse(res, result, pagination.page, pagination.pageSize);
}

export async function getOrderDetails(req, res) {
  if (!isValidObjectId(req.params.id)) return res.status(404).json({ message: "Order not found" });
  const db = await getDb();
  const order = await findOrder(db, req.params.id);
  if (!order) return res.status(404).json({ message: "Order not found" });
  if (
    req.user.role !== "admin" &&
    !isBuyerOrder(order, req.user) &&
    !isSellerOrder(order, req.user)
  ) {
    return res.status(404).json({ message: "Order not found" });
  }
  const reviewed = Boolean(await db.collection("reviews").findOne(
    { orderId: order._id.toString() },
    { projection: { _id: 1 } },
  ));
  return res.json({ order: serializeOrder(order, reviewed) });
}

async function updateOrderStatus(req, res, nextStatus, expectedStatus, roleCheck) {
  if (!isValidObjectId(req.params.id)) return res.status(404).json({ message: "Order not found" });
  const db = await getDb();
  const order = await findOrder(db, req.params.id);
  if (!order || !roleCheck(order, req.user)) {
    return res.status(404).json({ message: "Order not found" });
  }
  if (order.status === nextStatus) {
    await notifyOrderStatusChange(db, order, nextStatus, order.updatedAt || new Date());
    return res.json({ message: `Order ${nextStatus}`, order: serializeOrder(order) });
  }
  if (order.status !== expectedStatus || order.paymentStatus !== "paid") {
    return res.status(409).json({ message: `Only paid ${expectedStatus} orders can be ${nextStatus}` });
  }

  const now = new Date();
  const updateFields = { status: nextStatus, updatedAt: now };
  if (nextStatus === "shipped") updateFields.shippedAt = now;
  if (nextStatus === "delivered") updateFields.deliveredAt = now;
  const relationField = getOrderRelationField(order, req.user);
  if (!relationField) {
    return res.status(403).json({ message: "You are not allowed to update this order" });
  }
  const result = await getCollection(db).updateOne(
    {
      _id: order._id,
      status: expectedStatus,
      paymentStatus: "paid",
      [relationField]: req.user._id,
    },
    { $set: updateFields },
  );
  if (result.matchedCount !== 1) {
    return res.status(409).json({ message: "Order status changed before this update" });
  }

  const updatedOrder = { ...order, ...updateFields };
  await notifyOrderStatusChange(db, updatedOrder, nextStatus, now);
  return res.json({ message: `Order ${nextStatus}`, order: serializeOrder(updatedOrder) });
}

export async function cancelPendingOrder(req, res) {
  if (!isValidObjectId(req.params.id)) return res.status(404).json({ message: "Order not found" });
  const db = await getDb();
  const order = await findOrder(db, req.params.id);
  if (!order || !isBuyerOrder(order, req.user)) return res.status(404).json({ message: "Order not found" });
  if (order.status !== "pending" || order.paymentStatus !== "pending") {
    return res.status(409).json({ message: "Only unpaid pending orders can be cancelled" });
  }
  if (order.stripeSessionId) {
    const stripe = getStripe();
    if (stripe) {
      const session = await stripe.checkout.sessions.retrieve(order.stripeSessionId);
      if (!canCancelCheckoutSession(session)) {
        return res.status(409).json({ message: "This paid checkout session cannot be cancelled" });
      }
      if (session.status === "open") {
        await stripe.checkout.sessions.expire(order.stripeSessionId);
      }
    }
  }
  const now = new Date();
  const result = await getCollection(db).updateOne(
    { _id: order._id, buyerId: req.user._id, status: "pending", paymentStatus: "pending" },
    { $set: { status: "cancelled", updatedAt: now }, $unset: { stripeSessionId: "" } },
  );
  if (result.matchedCount !== 1) return res.status(409).json({ message: "Order changed before it could be cancelled" });
  const updated = { ...order, status: "cancelled", updatedAt: now };
  await notifyOrderStatusChange(db, updated, "cancelled", now);
  return res.json({ message: "Order cancelled", order: serializeOrder(updated) });
}

export async function markOrderShipped(req, res) {
  return updateOrderStatus(
    req,
    res,
    "shipped",
    "confirmed",
    (order, user) => isSellerOrder(order, user),
  );
}

export async function markOrderDelivered(req, res) {
  return updateOrderStatus(
    req,
    res,
    "delivered",
    "shipped",
    (order, user) => isBuyerOrder(order, user) || isSellerOrder(order, user),
  );
}
