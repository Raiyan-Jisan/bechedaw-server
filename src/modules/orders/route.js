import { Router } from "express";
import { notBanned, verifyAdmin, verifyApprovedSeller, verifyUser } from "../../middlewares/verifyRole.js";
import { verifyToken } from "../../middlewares/verifyToken.js";
import {
  createOrder,
  getOrderDetails,
  listAdminOrders,
  listBuyerOrders,
  listSellerOrders,
  markOrderDelivered,
  markOrderShipped,
} from "./controller.js";

const router = Router();
const buyerAuth = [verifyToken, notBanned, verifyUser];
const sellerAuth = [verifyToken, notBanned, verifyApprovedSeller];
const adminAuth = [verifyToken, notBanned, verifyAdmin];
const signedIn = [verifyToken, notBanned];

router.post("/", ...buyerAuth, createOrder);
router.get("/mine", ...buyerAuth, listBuyerOrders);
router.get("/seller", ...sellerAuth, listSellerOrders);
router.get("/admin", ...adminAuth, listAdminOrders);
router.patch("/:id/shipped", ...sellerAuth, markOrderShipped);
router.patch("/:id/delivered", ...buyerAuth, markOrderDelivered);
router.get("/:id", ...signedIn, getOrderDetails);

export default router;
