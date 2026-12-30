import { Router } from "express";
import { getDatabaseStatus, getServiceStatus } from "./controller.js";

const router = Router();

router.get("/", getServiceStatus);
router.get("/api/health", getDatabaseStatus);

export default router;
