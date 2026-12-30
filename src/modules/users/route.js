import { Router } from "express";
import { verifyToken } from "../../middlewares/verifyToken.js";
import { notBanned } from "../../middlewares/verifyRole.js";
import { getMe, updateMe } from "./controller.js";

const router = Router();

router.get("/me", verifyToken, notBanned, getMe);
router.patch("/me", verifyToken, notBanned, updateMe);

export default router;
