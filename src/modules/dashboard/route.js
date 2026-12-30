import { Router } from "express";
import { notBanned, verifyAdmin, verifyApprovedSeller, verifyUser } from "../../middlewares/verifyRole.js";
import { verifyToken } from "../../middlewares/verifyToken.js";
import { getAdminStats, getBuyerStats, getSellerStats } from "./controller.js";

const router = Router();

router.get("/admin", verifyToken, notBanned, verifyAdmin, getAdminStats);
router.get("/seller", verifyToken, notBanned, verifyApprovedSeller, getSellerStats);
router.get("/buyer", verifyToken, notBanned, verifyUser, getBuyerStats);

export default router;
