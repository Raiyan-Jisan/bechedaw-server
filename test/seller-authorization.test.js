import assert from "node:assert/strict";
import test from "node:test";
import { verifyApprovedSeller, verifyBuyer, notBanned } from "../src/middlewares/verifyRole.js";
import { getOrderRelationField, canCancelCheckoutSession, isSellerEligible } from "../src/modules/orders/controller.js";
import { isValidSellerDocument } from "../src/modules/sellerApplications/service.js";
import { buildReviewRecord } from "../src/modules/reviews/controller.js";

function responseDouble() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

test("pending sellers cannot pass the approved-seller gate", () => {
  const res = responseDouble();
  let continued = false;
  verifyApprovedSeller(
    { user: { role: "seller", sellerStatus: "pending" } },
    res,
    () => { continued = true; },
  );
  assert.equal(res.statusCode, 403);
  assert.equal(continued, false);
});

test("approved sellers pass the seller gate", () => {
  const res = responseDouble();
  let continued = false;
  verifyApprovedSeller(
    { user: { role: "seller", sellerStatus: "approved" } },
    res,
    () => { continued = true; },
  );
  assert.equal(continued, true);
});

test("buyers and sellers can pass the buyer-action gate", () => {
  for (const role of ["user", "seller"]) {
    const res = responseDouble();
    let continued = false;
    verifyBuyer({ user: { role } }, res, () => { continued = true; });
    assert.equal(continued, true);
  }
});

test("banned accounts are rejected by the shared guard", () => {
  const res = responseDouble();
  let continued = false;
  notBanned({ user: { isBanned: true } }, res, () => { continued = true; });
  assert.equal(res.statusCode, 403);
  assert.equal(continued, false);
});

test("identity documents must match their declared type", () => {
  assert.equal(
    isValidSellerDocument(Buffer.from("%PDF-1.7\n"), "application/pdf"),
    true,
  );
  assert.equal(
    isValidSellerDocument(Buffer.from("%PDF-1.7\n"), "image/jpeg"),
    false,
  );
});

test("seller purchases use buyer relation while shipped orders use seller relation", () => {
  const order = { buyerId: "seller-buyer", sellerId: "other-seller" };
  assert.equal(getOrderRelationField(order, { _id: "seller-buyer" }), "buyerId");
  assert.equal(getOrderRelationField(order, { _id: "other-seller" }), "sellerId");
  assert.equal(getOrderRelationField(order, { _id: "stranger" }), null);
});

test("paid checkout sessions cannot be cancelled", () => {
  assert.equal(canCancelCheckoutSession(null), true);
  assert.equal(canCancelCheckoutSession({ status: "open", payment_status: "unpaid" }), true);
  assert.equal(canCancelCheckoutSession({ status: "complete", payment_status: "paid" }), false);
});

test("seller eligibility requires approved unbanned seller role", async () => {
  const db = {
    collection() {
      return {
        findOne: async () => ({ role: "seller", sellerStatus: "approved", isBanned: false }),
      };
    },
  };
  assert.equal(await isSellerEligible(db, "507f1f77bcf86cd799439011"), true);
});

test("review records include seller ID", () => {
  const record = buildReviewRecord(
    { _id: { toString: () => "order-1" }, listingId: "listing-1", sellerId: "seller-1" },
    { _id: "buyer-1", name: "Buyer" },
    5,
    "Excellent purchase",
    new Date("2026-01-01T00:00:00Z"),
  );
  assert.equal(record.sellerId, "seller-1");
  assert.equal(record.orderId, "order-1");
});
