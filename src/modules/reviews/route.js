import { Router } from "express";
import { notBanned, verifyUser } from "../../middlewares/verifyRole.js";
import { verifyToken } from "../../middlewares/verifyToken.js";
import {
  createReview,
  getListingReviews,
  getMyReview,
} from "./controller.js";

const router = Router();
const buyerAuth = [verifyToken, notBanned, verifyUser];

router.get("/listing/:listingId", getListingReviews);
router.get("/mine/:orderId", ...buyerAuth, getMyReview);
router.post("/", ...buyerAuth, createReview);

export default router;
