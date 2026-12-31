import { Router } from "express";
import { notBanned, verifyAdmin, verifyApprovedSeller, verifyBuyer } from "../../middlewares/verifyRole.js";
import { verifyToken } from "../../middlewares/verifyToken.js";
import {
  createCheckoutSession,
  listAdminTransactions,
  refundOrder,
  listMyPayments,
  listSellerPayments,
  verifyCheckoutSession,
} from "./controller.js";

const router = Router();
const buyerAuth = [verifyToken, notBanned, verifyBuyer];
const adminAuth = [verifyToken, notBanned, verifyAdmin];
const sellerAuth = [verifyToken, notBanned, verifyApprovedSeller];

router.post("/create-checkout-session", ...buyerAuth, createCheckoutSession);
router.post("/verify", ...buyerAuth, verifyCheckoutSession);
router.get("/admin/transactions", ...adminAuth, listAdminTransactions);
router.get("/mine", ...buyerAuth, listMyPayments);
router.get("/seller", ...sellerAuth, listSellerPayments);
router.post("/admin/:orderId/refund", ...adminAuth, refundOrder);

export default router;
