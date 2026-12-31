
import { collectionName } from "./model.js";

export const getCollection = (db) => db.collection(collectionName);

export function getUsdAmount(priceBdt, bdtPerUsd = 120) {
  if (!Number.isSafeInteger(priceBdt) || priceBdt < 1) {
    throw new RangeError("Price must be a positive whole number in BDT");
  }

  if (!Number.isFinite(bdtPerUsd) || bdtPerUsd <= 0) {
    throw new RangeError("BDT_PER_USD must be a positive number");
  }

  const amount = Math.max(1, Math.ceil(priceBdt / bdtPerUsd));

  if (!Number.isSafeInteger(amount) || amount * 100 > 99_999_999) {
    throw new RangeError("Price exceeds Stripe Checkout's supported amount");
  }

  return amount;
}

export function buildCheckoutSessionOptions(order, clientUrl, bdtPerUsd) {
  const amountUsd = getUsdAmount(order.priceBdt, bdtPerUsd);
  const orderId = order._id.toString();

  return {
    mode: "payment",
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: amountUsd * 100,
          product_data: {
            name: order.listingTitle,
          },
        },
      },
    ],
    metadata: {
      orderId,
      listingId: order.listingId,
      buyerId: order.buyerId,
      sellerId: order.sellerId,
      buyerEmail: order.buyerEmail,
    },
    client_reference_id: orderId,
    customer_email: order.buyerEmail,
    success_url: `${clientUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${clientUrl}/payment/cancel?orderId=${encodeURIComponent(orderId)}`,
  };
}

export function serializePayment(payment) {
  return {
    _id: payment._id?.toString() || "",
    orderId: payment.orderId,
    transactionId: payment.transactionId,
    amountBdt: payment.amountBdt,
    amountUsd: payment.amountUsd,
    currency: payment.currency,
    status: payment.status,
    method: payment.method || "stripe",
    gatewayResponse: payment.gatewayResponse || null,
    refundedAt: payment.refundedAt || null,
    createdAt: payment.createdAt || null,
  };
}

export function classifyCheckoutSession(session) {
  if (!session) return "pending";

  if (session.status === "complete" && session.payment_status === "paid") {
    return "paid";
  }

  if (session.status === "open") return "pending";

  if (
    session.status === "expired" ||
    session.status === "canceled" ||
    session.status === "cancelled" ||
    session.payment_status === "failed" ||
    (session.payment_status === "unpaid" && session.status === "complete")
  ) {
    return "failed";
  }

  return "pending";
}

export async function upsertPaymentLifecycle(db, payment) {
  if (!payment?.orderId || !payment?.transactionId) {
    throw new Error("Payment order and transaction IDs are required");
  }

  const payments = getCollection(db);

  const transactionOwner = await payments.findOne({
    transactionId: payment.transactionId,
  });

  if (transactionOwner && transactionOwner.orderId !== payment.orderId) {
    throw new Error("Payment transaction is already linked to another order");
  }

  const existing = await payments.findOne({ orderId: payment.orderId });

  if (existing) {
    if (existing.status === "paid") {
      if (existing.transactionId !== payment.transactionId) {
        throw new Error("Payment transaction does not match the paid order");
      }

      return existing;
    }

    if (existing.status === "refunded") {
      return existing;
    }

    const { _id, orderId, createdAt, ...fields } = payment;

    await payments.updateOne(
      {
        _id: existing._id,
        status: { $nin: ["paid", "refunded"] },
      },
      {
        $set: { ...fields, updatedAt: new Date() },
      },
    );

    return { ...existing, ...fields };
  }

  try {
    await payments.insertOne(payment);
  } catch (error) {
    if (error?.code !== 11000) throw error;

    const duplicate = await payments.findOne({ orderId: payment.orderId });

    if (duplicate?.status === "paid") {
      if (duplicate.transactionId !== payment.transactionId) {
        throw new Error("Payment transaction does not match the paid order");
      }

      return duplicate;
    }

    if (duplicate?.status === "refunded") {
      return duplicate;
    }

    if (duplicate) {
      return upsertPaymentLifecycle(db, payment);
    }

    throw error;
  }

  return payment;
}

export async function markPaymentRecordStatus(db, payment, session) {
  const { orderId, createdAt, status = "paid", ...fields } = payment;
  const payments = getCollection(db);
  const options = session ? { session } : undefined;

  const transactionOwner = await payments.findOne(
    { transactionId: payment.transactionId },
    options,
  );

  if (transactionOwner && transactionOwner.orderId !== orderId) {
    throw new Error("Payment transaction is already linked to another order");
  }

  const existing = await payments.findOne({ orderId }, options);

  if (existing?.status === "refunded") {
    return existing;
  }

  if (existing?.status === "paid") {
    if (existing.transactionId !== payment.transactionId) {
      throw new Error("Payment transaction does not match the paid order");
    }

    return existing;
  }

  await payments.updateOne(
    {
      orderId,
      status: { $nin: ["paid", "refunded"] },
    },
    {
      $set: { ...fields, status, updatedAt: new Date() },
      $setOnInsert: { orderId, createdAt: createdAt || new Date() },
    },
    session
      ? { upsert: true, session }
      : { upsert: true },
  );

  return { ...payment, status };
}
