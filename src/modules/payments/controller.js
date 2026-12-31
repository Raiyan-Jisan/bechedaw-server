import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import { getDb, startSession } from "../../config/db.js";
import { env } from "../../config/env.js";
import { getStripe } from "../../config/stripe.js";
import { cleanString, isValidObjectId } from "../../utils/validators.js";
import {
  findOrder,
  getCollection as getOrders,
  notifyBuyerOfPayment,
  notifyOrderStatusChange,
  notifySellerOfNewOrder,
  serializeOrder,
} from "../orders/service.js";
import {
  buildCheckoutSessionOptions,
  getCollection,
  getUsdAmount,
  serializePayment,
  upsertPaymentLifecycle,
  markPaymentRecordStatus,
  classifyCheckoutSession,
} from "./service.js";

class ListingUnavailableError extends Error {}

class OrderConflictError extends Error {}

function paymentRecord(order, stripeSession, amountUsd, status = "paid") {
  const paymentIntentId = typeof stripeSession.payment_intent === "string"
    ? stripeSession.payment_intent
    : stripeSession.payment_intent?.id || "";
  const now = new Date();
  return {
    orderId: order._id.toString(),
    transactionId: stripeSession.id,
    paymentIntentId,
    buyerId: order.buyerId,
    sellerId: order.sellerId,
    amountBdt: order.priceBdt,
    amountUsd,
    currency: "usd",
    method: "stripe",
    gatewayResponse: {
      sessionId: stripeSession.id,
      status: stripeSession.status || "",
      paymentStatus: stripeSession.payment_status || status,
      currency: stripeSession.currency || "usd",
    },
    status,
    createdAt: now,
    updatedAt: now,
  };
}

export function sessionMatchesOrder(stripeSession, order, user) {
  const metadata = stripeSession.metadata || {};
  const customerEmail = stripeSession.customer_details?.email || stripeSession.customer_email || "";
  return typeof customerEmail === "string" &&
    metadata.orderId === order._id.toString() &&
    metadata.listingId === order.listingId &&
    metadata.buyerId === order.buyerId &&
    metadata.sellerId === order.sellerId &&
    metadata.buyerEmail?.toLowerCase() === order.buyerEmail?.toLowerCase() &&
    stripeSession.client_reference_id === order._id.toString() &&
    order.buyerId === user._id &&
    order.buyerEmail?.toLowerCase() === user.email?.toLowerCase() &&
    customerEmail.toLowerCase() === order.buyerEmail?.toLowerCase();
}

async function ensurePaymentNotifications(db, order, payment) {
  if (payment.status === "paid") {
    await Promise.all([
      notifySellerOfNewOrder(db, order, payment.createdAt || new Date()),
      notifyBuyerOfPayment(db, order, payment.createdAt || new Date()),
      notifyOrderStatusChange(db, order, "confirmed", payment.createdAt || new Date()),
    ]);
  }
}

function paymentResponse(res, message, order, payment, status = 200) {
  return res.status(status).json({
    message,
    order: serializeOrder(order),
    payment: serializePayment(payment),
  });
}

async function finalizePaidCheckoutSession(db, stripe, order, stripeSession, amountUsd, user) {
  const payments = getCollection(db);
  const existing = await payments.findOne({ orderId: order._id.toString() });
  if (existing?.status === "refunded") {
    return { order, payment: existing, message: "Payment was refunded", refunded: true };
  }
  if (existing?.status === "paid" &&
      existing.transactionId === stripeSession.id &&
      order.status === "confirmed" &&
      order.paymentStatus === "paid") {
    await ensurePaymentNotifications(db, order, existing);
    return { order, payment: existing, message: "Payment already verified" };
  }
 if (order.status === "paid" || order.paymentStatus === "paid") {
  if (existing?.status === "paid") {
    if (existing.transactionId !== stripeSession.id) {
      throw new OrderConflictError(
        "Order is already paid by a different checkout session"
      );
    }

    await ensurePaymentNotifications(db, order, existing);

    return {
      order,
      payment: existing,
      message: "Payment already verified",
    };
  }

  throw new OrderConflictError(
    "Order is already paid but the payment record does not match"
  );
}

  const payment = paymentRecord(order, stripeSession, amountUsd, "paid");
  const session = startSession();
  let confirmedOrder = order;
  let confirmedPayment = payment;
  try {
    await session.withTransaction(async () => {
      const duplicate = await payments.findOne({ orderId: order._id.toString() }, { session });
      if (duplicate?.status === "paid" &&
          duplicate.transactionId !== stripeSession.id) {
        throw new OrderConflictError("Order is already paid by a different checkout session");
      }
      if (duplicate?.status === "refunded") {
        throw new OrderConflictError("Payment was refunded");
      }

      const listingUpdate = await db.collection("listings").updateOne(
        {
          _id: new ObjectId(order.listingId),
          sellerId: order.sellerId,
          status: { $in: ["approved", "active"] },
          isRemoved: { $ne: true },
          isDeleted: { $ne: true },
        },
        { $set: { status: "sold", soldAt: new Date(), soldOrderId: order._id.toString() } },
        { session },
      );
      if (listingUpdate.matchedCount !== 1) {
        throw new ListingUnavailableError("The listing sold before payment verification completed");
      }

      const now = new Date();
      const orderUpdate = await getOrders(db).updateOne(
        {
          _id: order._id,
          buyerId: user._id,
          status: "pending",
          paymentStatus: "pending",
          stripeSessionId: stripeSession.id,
        },
        {
          $set: {
            status: "confirmed",
            paymentStatus: "paid",
            paidAt: now,
            updatedAt: now,
          },
        },
        { session },
      );
      if (orderUpdate.matchedCount !== 1) {
        throw new OrderConflictError("Order changed before payment could be confirmed");
      }

      payment.createdAt = now;
      payment.updatedAt = now;
      await markPaymentRecordStatus(db, payment, session);
      confirmedPayment = await payments.findOne({ orderId: order._id.toString() }, { session });
      confirmedOrder = await getOrders(db).findOne({ _id: order._id }, { session });
    });
  } catch (error) {
    if (error instanceof ListingUnavailableError) {
      const refunded = await finalizeUnavailableListingRefund(db, stripe, order, stripeSession, amountUsd);
      return {
        order: refunded.order,
        payment: refunded.payment,
        message: refunded.alreadyPaid
          ? "Payment already verified"
          : "The listing sold during checkout; Stripe has been asked to refund your payment",
        refunded: true,
      };
    }
    throw error;
  } finally {
    await session.endSession();
  }

  await ensurePaymentNotifications(db, confirmedOrder, confirmedPayment);
  return { order: confirmedOrder, payment: confirmedPayment, message: "Payment verified" };
}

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

export async function listAdminTransactions(req, res) {
  const pagination = parsePage(req.query);
  if (pagination.error) return res.status(400).json({ message: pagination.error });
  const status = cleanString(req.query.status, 20);
  if (status && status !== "all" && !["paid", "refunded", "failed", "pending"].includes(status)) {
    return res.status(400).json({ message: "Invalid transaction status" });
  }
  const search = cleanString(req.query.search, 100);
  const pipeline = [];
  if (status && status !== "all") pipeline.push({ $match: { status } });
  pipeline.push(
    {
      $lookup: {
        from: "orders",
        let: { orderObjectId: { $convert: { input: "$orderId", to: "objectId", onError: null, onNull: null } } },
        pipeline: [
          { $match: { $expr: { $eq: ["$_id", "$$orderObjectId"] } } },
          { $project: { listingTitle: 1, buyerEmail: 1, sellerEmail: 1 } },
        ],
        as: "order",
      },
    },
    { $unwind: { path: "$order", preserveNullAndEmptyArrays: true } },
  );
  if (search) {
    const expression = new RegExp(escapeRegex(search), "i");
    pipeline.push({
      $match: {
        $or: [
          { transactionId: expression },
          { orderId: expression },
          { buyerId: expression },
          { sellerId: expression },
          { "order.buyerEmail": expression },
          { "order.sellerEmail": expression },
          { "order.listingTitle": expression },
        ],
      },
    });
  }
  pipeline.push({
    $facet: {
      metadata: [{ $count: "total" }],
      transactions: [
        { $sort: { createdAt: -1, _id: -1 } },
        { $skip: (pagination.page - 1) * pagination.pageSize },
        { $limit: pagination.pageSize },
        { $project: {
          _id: 1,
          orderId: 1,
          transactionId: 1,
          amountBdt: 1,
          amountUsd: 1,
          currency: 1,
          status: 1,
          method: 1,
          createdAt: 1,
          refundedAt: 1,
          buyerEmail: "$order.buyerEmail",
          sellerEmail: "$order.sellerEmail",
          listingTitle: "$order.listingTitle",
        } },
      ],
    },
  });
  const db = await getDb();
  const [result = { metadata: [], transactions: [] }] = await getCollection(db).aggregate(pipeline).toArray();
  const total = result.metadata[0]?.total || 0;
  return res.json({
    transactions: result.transactions.map((transaction) => ({ ...transaction, _id: transaction._id.toString() })),
    page: pagination.page,
    totalPages: Math.ceil(total / pagination.pageSize),
    total,
    pageSize: pagination.pageSize,
  });
}

async function getBuyerOrder(db, orderId, userId) {
  const order = await findOrder(db, orderId);
  if (!order || order.buyerId !== userId) return null;
  return order;
}

export async function createCheckoutSession(req, res) {
  const orderId = cleanString(req.body?.orderId, 24);
  if (!isValidObjectId(orderId)) return res.status(400).json({ message: "A valid order ID is required" });
  const stripe = getStripe();
  if (!stripe) return res.status(503).json({ message: "Stripe payments are not configured" });

  const db = await getDb();
  const order = await getBuyerOrder(db, orderId, req.user._id);
  if (!order) return res.status(404).json({ message: "Order not found" });
  if (order.status !== "pending" || order.paymentStatus !== "pending") {
    return res.status(409).json({ message: "This order is not eligible for payment" });
  }

  const listing = await db.collection("listings").findOne({
    _id: new ObjectId(order.listingId),
    status: { $in: ["approved", "active"] },
    isRemoved: { $ne: true },
    isDeleted: { $ne: true },
  });
  if (!listing) {
    if (order.stripeSessionId) {
      const priorSession = await stripe.checkout.sessions.retrieve(order.stripeSessionId);
      if (priorSession.status === "complete" && priorSession.payment_status === "paid") {
        if (!sessionMatchesOrder(priorSession, order, req.user)) {
          return res.status(403).json({ message: "Stripe session does not match this order and account" });
        }
        const amountUsd = getUsdAmount(order.priceBdt, env.bdtPerUsd);
        if (priorSession.currency !== "usd" || priorSession.amount_total !== amountUsd * 100) {
  return res.status(409).json({
    message: "Stripe payment amount or currency does not match the order",
  });
}
        const finalized = await finalizePaidCheckoutSession(db, stripe, order, priorSession, amountUsd, req.user);
        return res.status(finalized.refunded ? 409 : 200).json({
          verified: true,
          message: finalized.message,
          order: serializeOrder(finalized.order),
          payment: serializePayment(finalized.payment),
        });
      }
      if (priorSession.status === "open") {
        await stripe.checkout.sessions.expire(order.stripeSessionId);
      }
    }
    const now = new Date();
    await db.collection("orders").updateOne(
      { _id: order._id, status: "pending", paymentStatus: "pending" },
      { $set: { status: "cancelled", updatedAt: now } },
    );
    await notifyOrderStatusChange(db, { ...order, status: "cancelled" }, "cancelled", now);
    return res.status(409).json({ message: "This listing is no longer available; the pending order was cancelled" });
  }
  if (listing.sellerId === req.user._id || listing.sellerEmail === req.user.email) {
    return res.status(403).json({ message: "You cannot pay for your own listing" });
  }
  const seller = await db.collection("users").findOne(
    isValidObjectId(listing.sellerId) ? { _id: new ObjectId(listing.sellerId) } : { id: listing.sellerId },
    { projection: { role: 1, sellerStatus: 1, isBanned: 1 } },
  );
  if (!seller || seller.role !== "seller" || seller.sellerStatus !== "approved" || seller.isBanned === true) {
    return res.status(409).json({ message: "This listing seller is not currently eligible to sell" });
  }

  if (order.stripeSessionId) {
    const existingSession = await stripe.checkout.sessions.retrieve(order.stripeSessionId);
    if (existingSession.status === "open" && existingSession.url) {
      await upsertPaymentLifecycle(db, paymentRecord(order, existingSession, getUsdAmount(order.priceBdt, env.bdtPerUsd), "pending"));
      return res.json({ url: existingSession.url, sessionId: existingSession.id });
    }
    if (existingSession.status === "complete" && existingSession.payment_status === "paid") {
      if (!sessionMatchesOrder(existingSession, order, req.user)) {
        return res.status(403).json({ message: "Stripe session does not match this order and account" });
      }
      const amountUsd = getUsdAmount(order.priceBdt, env.bdtPerUsd);
      if (existingSession.currency !== "usd" || existingSession.amount_total !== amountUsd * 100) {
        return res.status(409).json({ message: "Stripe payment amount or currency does not match the order" });
      }
      const finalized = await finalizePaidCheckoutSession(db, stripe, order, existingSession, amountUsd, req.user);
      return res.json({
        verified: true,
        message: finalized.message,
        order: serializeOrder(finalized.order),
        payment: serializePayment(finalized.payment),
      });
    }
  }

  const lockToken = randomUUID();
  const now = new Date();
  const lockResult = await db.collection("orders").updateOne(
    {
      _id: order._id,
      buyerId: req.user._id,
      status: "pending",
      paymentStatus: "pending",
      $or: [
        { checkoutLockExpiresAt: { $lt: now } },
        { checkoutLockExpiresAt: { $exists: false } },
      ],
    },
    {
      $set: {
        checkoutLockToken: lockToken,
        checkoutLockExpiresAt: new Date(now.getTime() + 60_000),
      },
      $inc: { checkoutAttempts: 1 },
    },
  );
  if (lockResult.matchedCount !== 1) {
    const current = await findOrder(db, orderId);
    if (current?.stripeSessionId) {
      const currentSession = await stripe.checkout.sessions.retrieve(current.stripeSessionId);
      if (currentSession.status === "open" && currentSession.url) {
        return res.json({ url: currentSession.url, sessionId: currentSession.id });
      }
      if (currentSession.status === "complete" && currentSession.payment_status === "paid") {
        if (!sessionMatchesOrder(currentSession, current, req.user)) {
          return res.status(403).json({ message: "Stripe session does not match this order and account" });
        }
        const amountUsd = getUsdAmount(current.priceBdt, env.bdtPerUsd);
        if (currentSession.currency !== "usd" || currentSession.amount_total !== amountUsd * 100) {
  return res.status(409).json({
    message: "Stripe payment amount or currency does not match the order",
  });
}
        const finalized = await finalizePaidCheckoutSession(db, stripe, current, currentSession, amountUsd, req.user);
        return res.json({
          verified: true,
          message: finalized.message,
          order: serializeOrder(finalized.order),
          payment: serializePayment(finalized.payment),
        });
      }
    }
    return res.status(409).json({ message: "Checkout is being prepared; try again shortly" });
  }

  const lockedOrder = await findOrder(db, orderId);
  try {
    const checkoutOptions = buildCheckoutSessionOptions(lockedOrder, env.clientUrl, env.bdtPerUsd);
    const stripeSession = await stripe.checkout.sessions.create(checkoutOptions, {
      idempotencyKey: `order-${orderId}-attempt-${lockedOrder.checkoutAttempts}`,
    });
    if (!stripeSession.url) throw new Error("Stripe did not return a checkout URL");

    const update = await db.collection("orders").updateOne(
      { _id: order._id, checkoutLockToken: lockToken, status: "pending", paymentStatus: "pending" },
      {
        $set: {
          stripeSessionId: stripeSession.id,
          checkoutSessionExpiresAt: new Date(stripeSession.expires_at * 1000),
          updatedAt: new Date(),
        },
        $unset: { checkoutLockToken: "", checkoutLockExpiresAt: "" },
      },
    );
    if (update.matchedCount !== 1) {
      await stripe.checkout.sessions.expire(stripeSession.id);
      return res.status(409).json({ message: "Order changed before checkout could be started" });
    }
    await upsertPaymentLifecycle(
      db,
      paymentRecord(lockedOrder, stripeSession, getUsdAmount(lockedOrder.priceBdt, env.bdtPerUsd), "pending"),
    );
    return res.json({ url: stripeSession.url, sessionId: stripeSession.id });
  } catch (error) {
    await db.collection("orders").updateOne(
      { _id: order._id, checkoutLockToken: lockToken },
      { $unset: { checkoutLockToken: "", checkoutLockExpiresAt: "" } },
    );
    throw error;
  }
}

async function finalizeUnavailableListingRefund(db, stripe, order, stripeSession, amountUsd) {
  const priorPayment = await getCollection(db).findOne({ orderId: order._id.toString() });
  if (priorPayment?.status === "paid") {
    const currentOrder = await findOrder(db, order._id.toString());
    await ensurePaymentNotifications(db, currentOrder, priorPayment);
    return { order: currentOrder, payment: priorPayment, alreadyPaid: true };
  }
  if (priorPayment?.status === "refunded") {
    const currentOrder = await findOrder(db, order._id.toString());
    await notifyOrderStatusChange(db, currentOrder, "refunded", priorPayment.refundedAt || new Date());
    return { order: currentOrder, payment: priorPayment };
  }
  const paymentIntentId = typeof stripeSession.payment_intent === "string"
    ? stripeSession.payment_intent
    : stripeSession.payment_intent?.id;
  if (!paymentIntentId) {
    throw new Error("The listing sold before verification and Stripe did not return a payment intent for refund");
  }
  const refund = await stripe.refunds.create(
    { payment_intent: paymentIntentId },
    { idempotencyKey: `order-${order._id.toString()}-listing-unavailable-refund` },
  );
  const now = new Date();
  const payment = {
    ...paymentRecord(order, stripeSession, amountUsd, "refunded"),
    refundId: refund.id,
    refundedAt: now,
    updatedAt: now,
  };
  const session = startSession();
  let updatedOrder;
  let recordedPayment = payment;
  try {
    await session.withTransaction(async () => {
      const result = await db.collection("orders").updateOne(
        {
          _id: order._id,
          buyerId: order.buyerId,
          status: "pending",
          paymentStatus: "pending",
          stripeSessionId: stripeSession.id,
        },
        { $set: { status: "refunded", paymentStatus: "refunded", refundedAt: now, updatedAt: now } },
        { session },
      );
      if (result.matchedCount !== 1) {
        const existing = await getCollection(db).findOne({ transactionId: stripeSession.id }, { session });
        if (existing?.status === "refunded") {
          updatedOrder = await db.collection("orders").findOne({ _id: order._id }, { session });
          recordedPayment = existing;
          return;
        }
        throw new OrderConflictError("Order changed while the refund was being recorded");
      }
      await markPaymentRecordStatus(db, { ...payment, status: "refunded" }, session);
      updatedOrder = await db.collection("orders").findOne({ _id: order._id }, { session });
    });
  } finally {
    await session.endSession();
  }
  await notifyOrderStatusChange(db, updatedOrder, "refunded", now);
  return { order: updatedOrder, payment: recordedPayment };
}

export async function handleStripeWebhook(req, res) {
  const stripe = getStripe();
  if (!stripe || !env.stripeWebhookSecret) {
    return res.status(503).json({ message: "Stripe webhook is not configured" });
  }
  const signature = req.get("stripe-signature");
  if (!signature) return res.status(400).json({ message: "Missing Stripe signature" });

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, signature, env.stripeWebhookSecret);
  } catch (error) {
    return res.status(400).json({ message: `Invalid Stripe webhook: ${error.message}` });
  }
  if (["checkout.session.expired", "checkout.session.async_payment_failed", "payment_intent.payment_failed"].includes(event.type)) {
    const stripeSession = event.data.object;
    const orderId = stripeSession.metadata?.orderId;
    if (isValidObjectId(orderId)) {
      const db = await getDb();
      const failedOrder = await findOrder(db, orderId);
      // An expired event for an older session must not mark the current attempt as failed.
      if (failedOrder && failedOrder.stripeSessionId === stripeSession.id) {
        const amountUsd = getUsdAmount(failedOrder.priceBdt, env.bdtPerUsd);
        await upsertPaymentLifecycle(
          db,
          paymentRecord(failedOrder, {
            ...stripeSession,
            id: stripeSession.id || stripeSession.metadata?.transactionId || `failed-${orderId}`,
            status: "failed",
            payment_status: "failed",
          }, amountUsd, "failed"),
        );
      }
    }
    return res.status(200).json({ received: true });
  }
  if (event.type !== "checkout.session.completed") return res.status(200).json({ received: true });

  const stripeSession = event.data.object;
  if (stripeSession.status !== "complete" || stripeSession.payment_status !== "paid") {
    return res.status(200).json({ received: true });
  }
  const orderId = stripeSession.metadata?.orderId;
  if (!isValidObjectId(orderId)) return res.status(400).json({ message: "Webhook has invalid order metadata" });

  const db = await getDb();
  const order = await findOrder(db, orderId);
  if (!order) return res.status(404).json({ message: "Order not found" });
  const metadata = stripeSession.metadata || {};
  if (
    metadata.orderId !== order._id.toString() ||
    metadata.listingId !== order.listingId ||
    metadata.buyerId !== order.buyerId ||
    metadata.sellerId !== order.sellerId ||
    metadata.buyerEmail?.toLowerCase() !== order.buyerEmail?.toLowerCase() ||
    stripeSession.client_reference_id !== order._id.toString()
  ) {
    return res.status(400).json({ message: "Webhook session metadata does not match the order" });
  }

  const payments = getCollection(db);
  const existing = await payments.findOne({ orderId: order._id.toString() });
  if (existing) {
    if (existing.status === "refunded") {
      return res.status(200).json({ received: true, alreadyProcessed: true });
    }
    if (existing.status === "paid" && order.paymentStatus === "paid") {
      await ensurePaymentNotifications(db, order, existing);
      return res.status(200).json({ received: true, alreadyProcessed: true });
    }
  }
  if (order.paymentStatus === "paid" || order.status !== "pending") {
    return res.status(200).json({ received: true, alreadyProcessed: true });
  }

  const amountUsd = getUsdAmount(order.priceBdt, env.bdtPerUsd);
  if (stripeSession.currency !== "usd" || stripeSession.amount_total !== amountUsd * 100) {
    return res.status(400).json({ message: "Webhook amount or currency does not match the order" });
  }

  const payment = paymentRecord(order, stripeSession, amountUsd);
  const session = startSession();
  try {
    await session.withTransaction(async () => {
      const duplicate = await payments.findOne({ orderId: order._id.toString() }, { session });
      if (duplicate?.status === "paid") {
        if (order.paymentStatus === "paid") return;
      }
      if (duplicate?.status === "refunded") return;
      const listingUpdate = await db.collection("listings").updateOne(
        {
          _id: new ObjectId(order.listingId),
          sellerId: order.sellerId,
          status: { $in: ["approved", "active"] },
          isRemoved: { $ne: true },
          isDeleted: { $ne: true },
        },
        { $set: { status: "sold", soldAt: new Date(), soldOrderId: order._id.toString() } },
        { session },
      );
      if (listingUpdate.matchedCount !== 1) throw new ListingUnavailableError("Listing unavailable");

      const now = new Date();
      const orderUpdate = await getOrders(db).updateOne(
        { _id: order._id, status: "pending", paymentStatus: "pending", stripeSessionId: stripeSession.id },
        { $set: { status: "confirmed", paymentStatus: "paid", paidAt: now, updatedAt: now } },
        { session },
      );
      if (orderUpdate.matchedCount !== 1) throw new OrderConflictError("Order changed");
      payment.createdAt = now;
      payment.updatedAt = now;
      await markPaymentRecordStatus(db, payment, session);
    });
  } catch (error) {
    if (error instanceof ListingUnavailableError) {
      const refunded = await finalizeUnavailableListingRefund(db, stripe, order, stripeSession, amountUsd);
      if (refunded.alreadyPaid) {
        return res.status(200).json({ received: true, alreadyProcessed: true });
      }
      return res.status(200).json({ received: true, refunded: true });
    }
    if (error?.code === 11000) return res.status(200).json({ received: true, alreadyProcessed: true });
    throw error;
  } finally {
    await session.endSession();
  }

  const confirmedOrder = await findOrder(db, orderId);
  await ensurePaymentNotifications(db, confirmedOrder, payment);
  return res.status(200).json({ received: true });
}

export async function verifyCheckoutSession(req, res) {
  const sessionId = cleanString(req.body?.sessionId || req.body?.session_id, 255);
  if (!sessionId) return res.status(400).json({ message: "A Stripe session ID is required" });
  const stripe = getStripe();
  if (!stripe) return res.status(503).json({ message: "Stripe payments are not configured" });
  const stripeSession = await stripe.checkout.sessions.retrieve(sessionId);
  if (stripeSession.status !== "complete" || stripeSession.payment_status !== "paid") {
    const metadata = stripeSession.metadata || {};
    const failedOrderId = metadata.orderId;
    const lifecycleStatus = classifyCheckoutSession(stripeSession);
    if (isValidObjectId(failedOrderId)) {
      const db = await getDb();
      const failedOrder = await findOrder(db, failedOrderId);
      if (failedOrder && failedOrder.buyerId === req.user._id) {
        const amountUsd = getUsdAmount(failedOrder.priceBdt, env.bdtPerUsd);
        if (lifecycleStatus !== "pending") {
          await upsertPaymentLifecycle(
            db,
            paymentRecord(failedOrder, stripeSession, amountUsd, lifecycleStatus),
          );
        } else {
          await upsertPaymentLifecycle(
            db,
            paymentRecord(failedOrder, stripeSession, amountUsd, "pending"),
          );
        }
      }
    }
    return res.status(409).json({ message: "Stripe has not confirmed a completed payment" });
  }

  const metadata = stripeSession.metadata || {};
  const orderId = metadata.orderId;
  if (!isValidObjectId(orderId)) {
    return res.status(400).json({ message: "Stripe session has invalid order metadata" });
  }
  const db = await getDb();
  const order = await getBuyerOrder(db, orderId, req.user._id);
  if (!order) return res.status(404).json({ message: "Order not found" });
  if (!sessionMatchesOrder(stripeSession, order, req.user)) {
    return res.status(403).json({ message: "Stripe session does not match this order and account" });
  }
  if (order.stripeSessionId !== stripeSession.id) {
    return res.status(409).json({ message: "This checkout session is no longer active for the order" });
  }

  const amountUsd = getUsdAmount(order.priceBdt, env.bdtPerUsd);
  if (
    stripeSession.currency !== "usd" ||
    stripeSession.amount_total !== amountUsd * 100
  ) {
    return res.status(409).json({ message: "Stripe payment amount or currency does not match the order" });
  }

  const payments = getCollection(db);
  const existingPayment = await payments.findOne({
    $or: [
      { orderId: order._id.toString() },
      { transactionId: stripeSession.id },
    ],
  });
  if (existingPayment) {
    if (existingPayment.orderId !== order._id.toString() || existingPayment.buyerId !== req.user._id) {
      return res.status(409).json({ message: "Stripe transaction is linked to a different order" });
    }
    if (existingPayment.status === "refunded") {
      await ensurePaymentNotifications(db, order, existingPayment);
      return paymentResponse(res, "Payment was refunded because the listing sold", order, existingPayment);
    }
  if (existingPayment.status === "paid" && order.paymentStatus === "paid") {
  if (existingPayment.transactionId !== stripeSession.id) {
    return res.status(409).json({
      message: "Order is already paid by a different checkout session",
    });
  }

  await ensurePaymentNotifications(db, order, existingPayment);

  return paymentResponse(
    res,
    "Payment already verified",
    order,
    existingPayment
  );
}
    if (existingPayment.status === "paid" && order.status === "pending") {
      const finalized = await finalizePaidCheckoutSession(db, stripe, order, stripeSession, amountUsd, req.user);
      return paymentResponse(res, finalized.message, finalized.order, finalized.payment);
    }
  }
  if (order.paymentStatus === "paid") {
    return res.status(409).json({ message: "Order is already paid by a different checkout session" });
  }
  if (order.status !== "pending" || order.paymentStatus !== "pending") {
    return res.status(409).json({ message: "This order is not eligible for payment verification" });
  }

  const payment = paymentRecord(order, stripeSession, amountUsd);
  const session = startSession();
  let confirmedOrder;
  let confirmedPayment = payment;
  try {
    await session.withTransaction(async () => {
      const duplicate = await payments.findOne({ orderId: order._id.toString() }, { session });
      if (duplicate) {
        if (duplicate.orderId !== order._id.toString() || duplicate.buyerId !== req.user._id) {
          throw new OrderConflictError("Stripe transaction is linked to a different order");
        }
        if (duplicate.status === "refunded") {
          throw new OrderConflictError("Payment was refunded");
        }
      }

      const listingUpdate = await db.collection("listings").updateOne(
        {
          _id: new ObjectId(order.listingId),
          sellerId: order.sellerId,
          status: { $in: ["approved", "active"] },
          isRemoved: { $ne: true },
          isDeleted: { $ne: true },
        },
        { $set: { status: "sold", soldAt: new Date(), soldOrderId: order._id.toString() } },
        { session },
      );
      if (listingUpdate.matchedCount !== 1) {
        throw new ListingUnavailableError("The listing sold before payment verification completed");
      }

      const now = new Date();
      const orderUpdate = await getOrders(db).updateOne(
        {
          _id: order._id,
          buyerId: req.user._id,
          status: "pending",
          paymentStatus: "pending",
          stripeSessionId: stripeSession.id,
        },
        {
          $set: {
            status: "confirmed",
            paymentStatus: "paid",
            paidAt: now,
            updatedAt: now,
          },
        },
        { session },
      );
      if (orderUpdate.matchedCount !== 1) {
        throw new OrderConflictError("Order changed before payment could be confirmed");
      }

      payment.createdAt = now;
      payment.updatedAt = now;
      await markPaymentRecordStatus(db, payment, session);
      confirmedOrder = await getOrders(db).findOne({ _id: order._id }, { session });
    });
  } catch (error) {
    if (error instanceof ListingUnavailableError) {
      const currentPayment = await payments.findOne({ transactionId: stripeSession.id });
      if (currentPayment?.status === "paid") {
        const currentOrder = await findOrder(db, orderId);
        await ensurePaymentNotifications(db, currentOrder, currentPayment);
        return paymentResponse(res, "Payment already verified", currentOrder, currentPayment);
      }
      if (currentPayment?.status === "refunded") {
        return paymentResponse(res, "Payment was refunded because the listing sold", await findOrder(db, orderId), currentPayment);
      }
      const refunded = await finalizeUnavailableListingRefund(db, stripe, order, stripeSession, amountUsd);
      if (refunded.alreadyPaid) {
        return paymentResponse(res, "Payment already verified", refunded.order, refunded.payment);
      }
      return paymentResponse(
        res,
        "The listing sold during checkout; Stripe has been asked to refund your payment",
        refunded.order,
        refunded.payment,
        409,
      );
    }
    if (error?.code === 11000) {
      const duplicate = await payments.findOne({ orderId: order._id.toString() });
      if (duplicate?.orderId === order._id.toString() && duplicate.buyerId === req.user._id) {
        const currentOrder = await findOrder(db, orderId);
        await ensurePaymentNotifications(db, currentOrder, duplicate);
        return paymentResponse(res, "Payment already verified", currentOrder, duplicate);
      }
    }
    if (error instanceof OrderConflictError) {
      return res.status(409).json({ message: error.message });
    }
    throw error;
  } finally {
    await session.endSession();
  }

  await ensurePaymentNotifications(db, confirmedOrder, confirmedPayment);
  return paymentResponse(res, "Payment verified", confirmedOrder, confirmedPayment, 200);
}

async function listPaymentsForParty(db, filter) {
  const payments = await getCollection(db).find(filter).sort({ createdAt: -1, _id: -1 }).limit(50).toArray();
  return payments.map(serializePayment);
}

export async function listMyPayments(req, res) {
  const db = await getDb();
  return res.json({ payments: await listPaymentsForParty(db, { buyerId: req.user._id }) });
}

export async function listSellerPayments(req, res) {
  const db = await getDb();
  return res.json({ payments: await listPaymentsForParty(db, { sellerId: req.user._id }) });
}

export async function refundOrder(req, res) {
  const orderId = cleanString(req.params.orderId, 24);
  if (!isValidObjectId(orderId)) return res.status(404).json({ message: "Order not found" });
  const stripe = getStripe();
  const db = await getDb();
  const order = await findOrder(db, orderId);
  if (!order) return res.status(404).json({ message: "Order not found" });
  const payments = getCollection(db);
  const payment = await payments.findOne({ orderId });
  if (order.paymentStatus === "refunded" && payment?.status === "refunded") {
    return paymentResponse(res, "Order was already refunded", order, payment);
  }
  if (order.paymentStatus !== "paid" || payment?.status !== "paid") {
    return res.status(409).json({ message: "Only paid orders can be refunded" });
  }
  if (payment.paymentIntentId && !stripe) {
    return res.status(503).json({ message: "Stripe payments are not configured" });
  }

  let refund = null;
  if (payment.paymentIntentId) {
    refund = await stripe.refunds.create(
      { payment_intent: payment.paymentIntentId },
      { idempotencyKey: `order-${orderId}-admin-refund` },
    );
  }

  const now = new Date();
  const session = startSession();
  let updatedOrder;
  let updatedPayment;
  try {
    await session.withTransaction(async () => {
      const orderUpdate = await getOrders(db).updateOne(
        { _id: order._id, paymentStatus: "paid" },
        { $set: { status: "refunded", paymentStatus: "refunded", refundedAt: now, updatedAt: now } },
        { session },
      );
      if (orderUpdate.matchedCount !== 1) {
        const currentOrder = await getOrders(db).findOne({ _id: order._id }, { session });
        if (currentOrder?.paymentStatus === "refunded") {
          updatedOrder = currentOrder;
          updatedPayment = await payments.findOne({ orderId }, { session });
          return;
        }
        throw new OrderConflictError("Order changed before refund could be recorded");
      }
      const paymentUpdate = await payments.updateOne(
        { _id: payment._id, status: "paid" },
        {
          $set: {
            status: "refunded",
            refundId: refund?.id || "",
            refundedAt: now,
            updatedAt: now,
          },
        },
        { session },
      );
      if (paymentUpdate.matchedCount !== 1) {
        throw new OrderConflictError("Payment changed before refund could be recorded");
      }
      updatedOrder = await getOrders(db).findOne({ _id: order._id }, { session });
      updatedPayment = await payments.findOne({ orderId }, { session });
    });
  } catch (error) {
    if (error instanceof OrderConflictError) {
      return res.status(409).json({ message: error.message });
    }
    throw error;
  } finally {
    await session.endSession();
  }

  await notifyOrderStatusChange(db, updatedOrder, "refunded", now);
  return paymentResponse(res, "Order refunded", updatedOrder, updatedPayment);
}
