import assert from "node:assert/strict";
import test from "node:test";
import { ObjectId } from "mongodb";
import { buildCheckoutSessionOptions, getUsdAmount } from "./service.js";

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
