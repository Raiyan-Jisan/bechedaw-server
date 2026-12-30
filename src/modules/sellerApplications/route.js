import { Router } from "express";
import multer from "multer";
import { notBanned, verifyAdmin, verifyUser } from "../../middlewares/verifyRole.js";
import { verifyToken } from "../../middlewares/verifyToken.js";
import { allowedDocumentTypes, maxDocumentBytes } from "./model.js";
import {
  getAdminDocument,
  getMine,
  listForAdmin,
  reviewApplication,
  submitApplication,
} from "./controller.js";

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxDocumentBytes, files: 1 },
  fileFilter(_req, file, callback) {
    if (allowedDocumentTypes.has(file.mimetype)) return callback(null, true);
    return callback(new Error("Only JPG, PNG, WEBP or PDF documents are allowed"));
  },
});

function parseDocument(req, res, next) {
  upload.single("document")(req, res, (error) => {
    if (!error) return next();
    const message = error.code === "LIMIT_FILE_SIZE"
      ? "Identity document must be 5 MB or smaller"
      : error.message || "Invalid document upload";
    return res.status(400).json({ message });
  });
}

router.get("/mine", verifyToken, notBanned, getMine);
router.post("/", verifyToken, notBanned, verifyUser, parseDocument, submitApplication);
router.get("/admin", verifyToken, notBanned, verifyAdmin, listForAdmin);
router.get("/admin/:id/document", verifyToken, notBanned, verifyAdmin, getAdminDocument);
router.patch("/admin/:id", verifyToken, notBanned, verifyAdmin, reviewApplication);

export default router;
