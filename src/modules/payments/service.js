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
    line_items: [{
      quantity: 1,
      price_data: {
        currency: "usd",
        unit_amount: amountUsd * 100,
        product_data: {
          name: order.listingTitle,
        },
      },
    }],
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

export async function upsertPaymentLifecycle(db, payment) {
  if (!payment?.orderId || !payment?.transactionId) {
    throw new Error("Payment order and transaction IDs are required");
  }
  const payments = getCollection(db);
  const existing = await payments.findOne({
    $or: [
      { orderId: payment.orderId },
      { transactionId: payment.transactionId },
    ],
  });
  if (existing) {
    if (existing.status === "paid" || existing.status === "refunded") {
      return existing;
    }
    if (existing.status === payment.status) {
      await payments.updateOne(
        { _id: existing._id },
        { $set: {
          transactionId: payment.transactionId,
          paymentIntentId: payment.paymentIntentId || existing.paymentIntentId || "",
          amountBdt: payment.amountBdt,
          amountUsd: payment.amountUsd,
          currency: payment.currency || existing.currency || "usd",
          method: payment.method || existing.method || "stripe",
          gatewayResponse: payment.gatewayResponse || existing.gatewayResponse || null,
          updatedAt: new Date(),
        } },
      );
      return { ...existing, ...payment, gatewayResponse: payment.gatewayResponse || existing.gatewayResponse || null };
    }
    await payments.updateOne(
      { _id: existing._id },
      { $set: {
        status: payment.status,
        method: payment.method || existing.method || "stripe",
        gatewayResponse: payment.gatewayResponse || existing.gatewayResponse || null,
        updatedAt: new Date(),
      } },
    );
    return { ...existing, ...payment, status: payment.status };
  }
  try {
    await payments.insertOne(payment);
  } catch (error) {
    if (error?.code !== 11000) throw error;
    const duplicate = await payments.findOne({
      $or: [{ orderId: payment.orderId }, { transactionId: payment.transactionId }],
    });
    if (duplicate) return duplicate.status === "paid" || duplicate.status === "refunded"
      ? duplicate
      : upsertPaymentLifecycle(db, payment);
  }
  return payment;
}

export async function markPaymentRecordStatus(db, payment, session) {
  const payments = getCollection(db);
  const now = payment.createdAt || new Date();
  const paidPayment = {
    ...payment,
    status: "paid",
    createdAt: existingCreatedAt(payment),
    updatedAt: now,
  };
  await payments.updateOne(
    { orderId: payment.orderId },
    {
      $set: paidPayment,
      $setOnInsert: { orderId: payment.orderId, createdAt: now },
    },
    session ? { upsert: true, session } : { upsert: true },
  );
  return paidPayment;
}

function existingCreatedAt(payment) {
  return payment.createdAt instanceof Date ? payment.createdAt : new Date();
}
