import { isValidImage, uploadImageToImgBB } from "./service.js";

export async function uploadImage(req, res) {
  if (!req.file) {
    return res.status(400).json({ message: "No image file received" });
  }
  if (!isValidImage(req.file.buffer)) {
    return res.status(400).json({ message: "The file is not a valid image" });
  }

  const url = await uploadImageToImgBB(req.file.buffer);
  return res.status(201).json({ url });
}
