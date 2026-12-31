import { Router } from "express";
import { notBanned, verifyAdmin, verifyBuyer } from "../../middlewares/verifyRole.js";
import { verifyToken } from "../../middlewares/verifyToken.js";
import {
  createReview,
  getFeaturedReviews,
  getListingReviews,
  getMyReview,
  listAdminReviews,
  listMyReviews,
  removeAdminReview,
} from "./controller.js";

const router = Router();
const buyerAuth = [verifyToken, notBanned, verifyBuyer];
const adminAuth = [verifyToken, notBanned, verifyAdmin];

router.get("/listing/:listingId", getListingReviews);
router.get("/featured", getFeaturedReviews);
router.get("/mine", ...buyerAuth, listMyReviews);
router.get("/mine/:orderId", ...buyerAuth, getMyReview);
router.post("/", ...buyerAuth, createReview);
router.get("/admin", ...adminAuth, listAdminReviews);
router.delete("/admin/:id", ...adminAuth, removeAdminReview);

export default router;
