import { Router } from "express";
import { notBanned, verifyAdmin, verifyUser } from "../../middlewares/verifyRole.js";
import { verifyToken } from "../../middlewares/verifyToken.js";
import {
  createCheckoutSession,
  refundOrder,
  verifyCheckoutSession,
} from "./controller.js";

const router = Router();
const buyerAuth = [verifyToken, notBanned, verifyUser];
const adminAuth = [verifyToken, notBanned, verifyAdmin];

router.post("/create-checkout-session", ...buyerAuth, createCheckoutSession);
router.post("/verify", ...buyerAuth, verifyCheckoutSession);
router.post("/admin/:orderId/refund", ...adminAuth, refundOrder);

export default router;
