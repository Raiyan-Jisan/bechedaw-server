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
