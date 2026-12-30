import { Router } from "express";
import { notBanned, verifyAdmin } from "../../middlewares/verifyRole.js";
import { verifyToken } from "../../middlewares/verifyToken.js";
import {
  createCategory,
  editCategory,
  getAdminCategories,
  getPublicCategories,
  getPublicCategory,
  getPopularCategories,
  removeCategory,
} from "./controller.js";

const router = Router();

router.get("/", getPublicCategories);
router.get("/popular", getPopularCategories);
router.get("/admin", verifyToken, notBanned, verifyAdmin, getAdminCategories);
router.post("/", verifyToken, notBanned, verifyAdmin, createCategory);
router.get("/:id", getPublicCategory);
router.patch("/:id", verifyToken, notBanned, verifyAdmin, editCategory);
router.delete("/:id", verifyToken, notBanned, verifyAdmin, removeCategory);

export default router;
