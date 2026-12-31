import assert from "node:assert/strict";
import test from "node:test";
import { ObjectId } from "mongodb";
import { parseShippingAddress } from "../orders/controller.js";
import { sessionMatchesOrder } from "./controller.js";
import { buildCheckoutSessionOptions, getUsdAmount, upsertPaymentLifecycle, markPaymentRecordStatus, classifyCheckoutSession } from "./service.js";

test("BDT conversion rounds up and enforces a one-dollar minimum", () => {
  assert.equal(getUsdAmount(1, 120), 1);
  assert.equal(getUsdAmount(120, 120), 1);
  assert.equal(getUsdAmount(121, 120), 2);
});

test("BDT conversion rejects invalid amounts and conversion rates", () => {
  assert.throws(() => getUsdAmount(0, 120), RangeError);
  assert.throws(() => getUsdAmount(100, 0), RangeError);
});

test("Checkout payload is built from the persisted order and USD conversion", () => {
  const order = {
    _id: new ObjectId("65d1f6b8c5a103341a0e8a12"),
    listingId: "65d1f6b8c5a103341a0e8a13",
    listingTitle: "Handwoven cotton saree",
    buyerId: "buyer-id",
    buyerEmail: "buyer@example.test",
    sellerId: "seller-id",
    priceBdt: 121,
  };
  const options = buildCheckoutSessionOptions(order, "https://bechedaw.example", 120);
  assert.equal(options.mode, "payment");
  assert.equal(options.line_items[0].price_data.unit_amount, 200);
  assert.equal(options.line_items[0].price_data.currency, "usd");
  assert.deepEqual(options.metadata, {
    orderId: order._id.toString(),
    listingId: order.listingId,
    buyerId: order.buyerId,
    sellerId: order.sellerId,
    buyerEmail: order.buyerEmail,
  });
  assert.equal(options.client_reference_id, order._id.toString());
  assert.equal(options.customer_email, order.buyerEmail);
  assert.equal(options.success_url, "https://bechedaw.example/payment/success?session_id={CHECKOUT_SESSION_ID}");
  assert.equal(options.cancel_url, `https://bechedaw.example/payment/cancel?orderId=${order._id}`);
});

test("Stripe session metadata, reference, customer, and buyer must match the order", () => {
  const order = {
    _id: new ObjectId("65d1f6b8c5a103341a0e8a12"),
    listingId: "65d1f6b8c5a103341a0e8a13",
    buyerId: "buyer-id",
    buyerEmail: "buyer@example.test",
    sellerId: "seller-id",
  };
  const user = { _id: order.buyerId, email: "BUYER@example.test" };
  const stripeSession = {
    metadata: {
      orderId: order._id.toString(),
      listingId: order.listingId,
      buyerId: order.buyerId,
      buyerEmail: order.buyerEmail,
      sellerId: order.sellerId,
    },
    client_reference_id: order._id.toString(),
    customer_details: { email: "buyer@example.test" },
  };
  assert.equal(sessionMatchesOrder(stripeSession, order, user), true);
  assert.equal(sessionMatchesOrder({
    ...stripeSession,
    metadata: { ...stripeSession.metadata, sellerId: "different-seller" },
  }, order, user), false);
});

test("shipping address validation trims fields and rejects incomplete addresses", () => {
  const parsed = parseShippingAddress({
    recipientName: "  Buyer Name ",
    phone: " +880 1712345678 ",
    address: "  12 Dhanmondi Road  ",
    city: " Dhaka ",
    postalCode: " 1209 ",
  });
  assert.deepEqual(parsed.address, {
    recipientName: "Buyer Name",
    phone: "+880 1712345678",
    address: "12 Dhanmondi Road",
    city: "Dhaka",
    postalCode: "1209",
  });
  assert.equal(parseShippingAddress({ city: "Dhaka" }).error, "Recipient name must be at least 2 characters");
});

test("create pending -> verify -> paid updates the same payment record", async () => {
  let record = null;
  let insertCount = 0;
  const payments = {
    findOne: async () => record,
    insertOne: async (payment) => {
      insertCount += 1;
      record = { _id: "payment-1", ...payment };
      return { insertedId: "payment-1" };
    },
    updateOne: async (_filter, update) => {
      record = { ...record, ...update.$set };
      return { matchedCount: 1 };
    },
  };
  const db = { collection: () => payments };
  const base = {
    orderId: "order-1",
    transactionId: "session-1",
    amountBdt: 120,
    amountUsd: 1,
    currency: "usd",
    method: "stripe",
    gatewayResponse: { status: "open" },
  };
  await upsertPaymentLifecycle(db, { ...base, status: "pending" });
  await upsertPaymentLifecycle(db, { ...base, status: "failed", gatewayResponse: { status: "failed" } });
  await markPaymentRecordStatus(db, { ...base, status: "paid", gatewayResponse: { status: "paid" } });
  assert.equal(insertCount, 1);
  assert.equal(record.status, "paid");
});

test("same payment record is confirmed through the webhook lifecycle", async () => {
  let record = null;
  const payments = {
    findOne: async () => record,
    insertOne: async (payment) => { record = { _id: "payment-1", ...payment }; return { insertedId: "payment-1" }; },
    updateOne: async (_filter, update) => { record = { ...record, ...update.$set }; return { matchedCount: 1 }; },
  };
  const db = { collection: () => payments };
  await upsertPaymentLifecycle(db, {
    orderId: "order-2", transactionId: "session-2", status: "pending",
    amountBdt: 240, amountUsd: 2, currency: "usd", method: "stripe",
  });
  await markPaymentRecordStatus(db, {
    orderId: "order-2", transactionId: "session-2", status: "paid",
    amountBdt: 240, amountUsd: 2, currency: "usd", method: "stripe",
  });
  assert.equal(record.status, "paid");
  assert.equal(record.transactionId, "session-2");
});

test("retry after an expired session replaces the transaction ID without duplicating", async () => {
  let record = null;
  let insertCount = 0;
  const payments = {
    findOne: async () => record,
    insertOne: async (payment) => { insertCount += 1; record = { _id: "payment-1", ...payment }; return { insertedId: "payment-1" }; },
    updateOne: async (_filter, update) => { record = { ...record, ...update.$set }; return { matchedCount: 1 }; },
  };
  const db = { collection: () => payments };
  await upsertPaymentLifecycle(db, {
    orderId: "order-3", transactionId: "expired-session", status: "pending",
    amountBdt: 360, amountUsd: 3, currency: "usd", method: "stripe",
  });
  await upsertPaymentLifecycle(db, {
    orderId: "order-3", transactionId: "retry-session", status: "pending",
    amountBdt: 360, amountUsd: 3, currency: "usd", method: "stripe",
  });
  assert.equal(insertCount, 1);
  assert.equal(record.status, "pending");
  assert.equal(record.transactionId, "retry-session");
});

test("open checkout sessions remain pending and only terminal states fail", () => {
  assert.equal(classifyCheckoutSession({ status: "open", payment_status: "unpaid" }), "pending");
  assert.equal(classifyCheckoutSession({ status: "expired", payment_status: "unpaid" }), "failed");
  assert.equal(classifyCheckoutSession({ status: "complete", payment_status: "paid" }), "paid");
  assert.equal(classifyCheckoutSession({ status: "complete", payment_status: "unpaid" }), "failed");
});

test("payment transaction mismatched to a different order is rejected", async () => {
  const payments = {
    findOne: async (filter) => {
      if (filter.transactionId === "session-other") {
        return { orderId: "order-other", transactionId: "session-other", status: "pending" };
      }
      return null;
    },
  };
  const db = { collection: () => payments };
  await assert.rejects(
    upsertPaymentLifecycle(db, {
      orderId: "order-current",
      transactionId: "session-other",
      status: "pending",
      amountBdt: 120,
      amountUsd: 1,
    }),
    /another order/,
  );
});
