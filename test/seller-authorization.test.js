import assert from "node:assert/strict";
import test from "node:test";
import { verifyApprovedSeller, verifyBuyer, notBanned } from "../src/middlewares/verifyRole.js";
import { isValidSellerDocument } from "../src/modules/sellerApplications/service.js";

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
