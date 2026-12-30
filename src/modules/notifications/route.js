import { Router } from "express";
import { notBanned } from "../../middlewares/verifyRole.js";
import { verifyToken } from "../../middlewares/verifyToken.js";
import { listMine, markAllAsRead, markAsRead } from "./controller.js";

const router = Router();
const signedIn = [verifyToken, notBanned];

router.get("/mine", ...signedIn, listMine);
router.patch("/read-all", ...signedIn, markAllAsRead);
router.patch("/:id/read", ...signedIn, markAsRead);

export default router;
