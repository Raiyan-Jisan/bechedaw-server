import { Router } from "express";
import multer from "multer";
import { verifyToken } from "../../middlewares/verifyToken.js";
import { notBanned } from "../../middlewares/verifyRole.js";
import { allowedImageTypes, maxImageBytes } from "./model.js";
import { uploadImage } from "./controller.js";

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxImageBytes, files: 1 },
  fileFilter(_req, file, callback) {
    if (allowedImageTypes.has(file.mimetype)) return callback(null, true);
    return callback(new Error("Only JPG, PNG, WEBP or GIF images are allowed"));
  },
});

function parseImage(req, res, next) {
  upload.single("image")(req, res, (error) => {
    if (!error) return next();
    const message = error.code === "LIMIT_FILE_SIZE"
      ? "Image must be 4 MB or smaller"
      : error.message || "Invalid image upload";
    return res.status(400).json({ message });
  });
}

router.post("/image", verifyToken, notBanned, parseImage, uploadImage);

export default router;
