import { Router } from "express";
import { notBanned, verifyAdmin, verifyApprovedSeller } from "../../middlewares/verifyRole.js";
import { verifyToken } from "../../middlewares/verifyToken.js";
import {
  browseListings,
  createSellerListing,
  deleteSellerListing as removeSellerListing,
  editSellerListing,
  getAdminListings,
  getListingDetails,
  getSellerListing,
  getSellerListings,
  removeAdminListing,
  reviewListing,
  setListingFeatured,
} from "./controller.js";

const router = Router();
const sellerAuth = [verifyToken, notBanned, verifyApprovedSeller];
const adminAuth = [verifyToken, notBanned, verifyAdmin];

router.get("/", browseListings);
router.get("/mine", ...sellerAuth, getSellerListings);
router.get("/mine/:id", ...sellerAuth, getSellerListing);
router.post("/", ...sellerAuth, createSellerListing);
router.get("/admin", ...adminAuth, getAdminListings);
router.patch("/admin/:id/approval", ...adminAuth, reviewListing);
router.patch("/admin/:id/featured", ...adminAuth, setListingFeatured);
router.delete("/admin/:id", ...adminAuth, removeAdminListing);
router.patch("/:id", ...sellerAuth, editSellerListing);
router.delete("/:id", ...sellerAuth, removeSellerListing);
router.get("/:id", getListingDetails);

export default router;
