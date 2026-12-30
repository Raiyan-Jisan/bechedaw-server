import { Router } from "express";
import { verifyToken } from "../../middlewares/verifyToken.js";
import { notBanned, verifyAdmin } from "../../middlewares/verifyRole.js";
import {
  getMe,
  listAdminUsers,
  promoteUserToSeller,
  setUserBanned,
  suspendSeller,
  updateMe,
} from "./controller.js";

const router = Router();

router.get("/me", verifyToken, notBanned, getMe);
router.patch("/me", verifyToken, notBanned, updateMe);
router.get("/admin", verifyToken, notBanned, verifyAdmin, listAdminUsers);
router.patch("/admin/:id/restriction", verifyToken, notBanned, verifyAdmin, setUserBanned);
router.post("/admin/:id/promote-seller", verifyToken, notBanned, verifyAdmin, promoteUserToSeller);
router.post("/admin/:id/suspend-seller", verifyToken, notBanned, verifyAdmin, suspendSeller);

export default router;
