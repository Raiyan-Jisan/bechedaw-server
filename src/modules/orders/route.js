import { Router } from "express";
import { notBanned, verifyAdmin, verifyApprovedSeller, verifyBuyer } from "../../middlewares/verifyRole.js";
import { verifyToken } from "../../middlewares/verifyToken.js";
import {
  createOrder,
  getOrderDetails,
  listAdminOrders,
  listBuyerOrders,
  listSellerOrders,
  markOrderDelivered,
  markOrderShipped,
  cancelPendingOrder,
} from "./controller.js";

const router = Router();
const buyerAuth = [verifyToken, notBanned, verifyBuyer];
const sellerAuth = [verifyToken, notBanned, verifyApprovedSeller];
const adminAuth = [verifyToken, notBanned, verifyAdmin];
const signedIn = [verifyToken, notBanned];

router.post("/", ...buyerAuth, createOrder);
router.get("/mine", ...buyerAuth, listBuyerOrders);
router.get("/seller", ...sellerAuth, listSellerOrders);
router.get("/admin", ...adminAuth, listAdminOrders);
router.patch("/:id/shipped", ...sellerAuth, markOrderShipped);
router.patch("/:id/cancel", ...buyerAuth, cancelPendingOrder);
router.patch("/:id/delivered", ...buyerAuth, markOrderDelivered);
router.get("/:id", ...signedIn, getOrderDetails);

export default router;
