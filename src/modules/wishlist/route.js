import { Router } from "express";
import { notBanned, verifyBuyer } from "../../middlewares/verifyRole.js";
import { verifyToken } from "../../middlewares/verifyToken.js";
import {
  addWishlistItem,
  getWishlist,
  removeWishlistItem,
} from "./controller.js";

const router = Router();
const buyerAuth = [verifyToken, notBanned, verifyBuyer];

router.get("/", ...buyerAuth, getWishlist);
router.post("/:listingId", ...buyerAuth, addWishlistItem);
router.delete("/:listingId", ...buyerAuth, removeWishlistItem);

export default router;
