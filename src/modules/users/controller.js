import { getCollections } from "../../config/db.js";
import { cleanString, isValidHttpUrl } from "../../utils/validators.js";
import { getUserFilter } from "./service.js";

const serializeUser = (user) => ({
  _id: user._id.toString(),
  name: user.name || "",
  email: user.email || "",
  image: user.image || "",
  profileImage: user.profileImage || user.image || "",
  role: user.role || "user",
  sellerStatus: user.sellerStatus || null,
  isBanned: user.isBanned === true,
  phone: user.phone || "",
  businessName: user.businessName || "",
  businessDescription: user.businessDescription || "",
  address: user.address || "",
  createdAt: user.createdAt || null,
});

export const getMe = (req, res) => res.json({ user: req.user });

export async function updateMe(req, res) {
  const body = req.body || {};
  const updates = {};

  if (body.name !== undefined) {
    const name = cleanString(body.name, 80);
    if (name.length < 2) {
      return res.status(400).json({ message: "Name must be at least 2 characters" });
    }
    updates.name = name;
  }
  if (body.phone !== undefined) {
    updates.phone = cleanString(body.phone, 30);
  }
  if (body.image !== undefined || body.profileImage !== undefined) {
    const image = cleanString(body.image ?? body.profileImage, 500);
    if (image && (!isValidHttpUrl(image) || !image.startsWith("https://"))) {
      return res.status(400).json({ message: "Profile image must be a valid HTTPS URL" });
    }
    updates.image = image;
    updates.profileImage = image;
  }

  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ message: "No valid profile fields provided" });
  }

  updates.updatedAt = new Date();
  const { users } = await getCollections();
  const filter = getUserFilter(req.user._id);
  const result = await users.updateOne(filter, { $set: updates });
  if (result.matchedCount !== 1) {
    return res.status(404).json({ message: "Account not found" });
  }

  const updatedUser = await users.findOne(filter);
  return res.json({ message: "Profile updated", user: serializeUser(updatedUser) });
}
