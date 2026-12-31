import { Router } from "express";
import { notBanned, verifyAdmin, verifyBuyer } from "../../middlewares/verifyRole.js";
import { verifyToken } from "../../middlewares/verifyToken.js";
import {
  createCheckoutSession,
  listAdminTransactions,
  refundOrder,
  verifyCheckoutSession,
} from "./controller.js";

const router = Router();
const buyerAuth = [verifyToken, notBanned, verifyBuyer];
const adminAuth = [verifyToken, notBanned, verifyAdmin];

router.post("/create-checkout-session", ...buyerAuth, createCheckoutSession);
router.post("/verify", ...buyerAuth, verifyCheckoutSession);
router.get("/admin/transactions", ...adminAuth, listAdminTransactions);
router.post("/admin/:orderId/refund", ...adminAuth, refundOrder);

export default router;
