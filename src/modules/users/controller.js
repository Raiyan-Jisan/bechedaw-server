import { getCollections } from "../../config/db.js";
import { cleanString, isValidHttpUrl } from "../../utils/validators.js";
import { getUserFilter } from "./service.js";

function parsePage(query) {
  const pageText = query.page === undefined ? "1" : String(query.page);
  const limitText = query.limit === undefined ? "8" : String(query.limit);
  if (!/^[1-9]\d*$/.test(pageText) || !/^[1-9]\d*$/.test(limitText)) {
    return { error: "Page and limit must be positive integers" };
  }
  const page = Number(pageText);
  const pageSize = Number(limitText);
  if (!Number.isSafeInteger(page) || !Number.isSafeInteger(pageSize) || pageSize > 50) {
    return { error: "Page must be valid and limit cannot exceed 50" };
  }
  return { page, pageSize };
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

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
  if (body.address !== undefined) {
    updates.address = cleanString(body.address, 300);
  }
  if (req.user.role === "seller") {
    if (body.businessName !== undefined) {
      updates.businessName = cleanString(body.businessName, 100);
    }
    if (body.businessDescription !== undefined) {
      updates.businessDescription = cleanString(body.businessDescription, 1000);
    }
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

export async function listAdminUsers(req, res) {
  const pagination = parsePage(req.query);
  if (pagination.error) return res.status(400).json({ message: pagination.error });
  const filter = {};
  const role = cleanString(req.query.role, 20);
  const sellerStatus = cleanString(req.query.sellerStatus, 20);
  const banned = cleanString(req.query.banned, 5);
  const search = cleanString(req.query.search, 100);
  if (role && role !== "all") {
    if (!["admin", "user", "seller"].includes(role)) return res.status(400).json({ message: "Invalid role filter" });
    filter.role = role;
  }
  if (sellerStatus && sellerStatus !== "all") {
    if (!["pending", "approved", "rejected"].includes(sellerStatus)) {
      return res.status(400).json({ message: "Invalid seller status filter" });
    }
    filter.sellerStatus = sellerStatus;
  }
  if (banned && banned !== "all") {
    if (!["true", "false"].includes(banned)) return res.status(400).json({ message: "Invalid banned filter" });
    filter.isBanned = banned === "true";
  }
  if (search) {
    const expression = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ name: expression }, { email: expression }, { businessName: expression }];
  }
  const { users } = await getCollections();
  const [total, rows] = await Promise.all([
    users.countDocuments(filter),
    users.find(filter, {
      projection: { name: 1, email: 1, image: 1, profileImage: 1, role: 1, sellerStatus: 1, isBanned: 1, businessName: 1, createdAt: 1 },
    }).sort({ createdAt: -1, _id: -1 })
      .skip((pagination.page - 1) * pagination.pageSize).limit(pagination.pageSize).toArray(),
  ]);
  return res.json({
    users: rows.map(serializeUser),
    page: pagination.page,
    totalPages: Math.ceil(total / pagination.pageSize),
    total,
    pageSize: pagination.pageSize,
  });
}

export async function setUserBanned(req, res) {
  const banned = req.body?.banned;
  if (typeof banned !== "boolean") return res.status(400).json({ message: "Banned status must be true or false" });
  const { users } = await getCollections();
  const filter = getUserFilter(req.params.id);
  const user = await users.findOne(filter);
  if (!user) return res.status(404).json({ message: "User not found" });
  if (user._id.toString() === req.user._id) {
    return res.status(409).json({ message: "You cannot change your own account restriction" });
  }
  if (user.role === "admin") return res.status(409).json({ message: "Admin accounts cannot be restricted here" });
  const now = new Date();
  const update = banned
    ? { $set: { isBanned: true, bannedAt: now, updatedAt: now } }
    : { $set: { isBanned: false, updatedAt: now }, $unset: { bannedAt: "" } };
  await users.updateOne(filter, update);
  const updatedUser = await users.findOne(filter);
  return res.json({ message: banned ? "User banned" : "User unbanned", user: serializeUser(updatedUser) });
}

export async function promoteUserToSeller(req, res) {
  const { users } = await getCollections();
  const filter = getUserFilter(req.params.id);
  const user = await users.findOne(filter);
  if (!user) return res.status(404).json({ message: "User not found" });
  if (user.role === "admin" || user.isBanned) {
    return res.status(409).json({ message: "This account cannot be promoted" });
  }
  const now = new Date();
  await users.updateOne(filter, {
    $set: { role: "seller", sellerStatus: "approved", sellerPromotedAt: now, updatedAt: now },
  });
  const updatedUser = await users.findOne(filter);
  return res.json({ message: "User promoted to seller", user: serializeUser(updatedUser) });
}

export async function suspendSeller(req, res) {
  const { users } = await getCollections();
  const filter = getUserFilter(req.params.id);
  const user = await users.findOne(filter);
  if (!user) return res.status(404).json({ message: "User not found" });
  if (user.role !== "seller") return res.status(409).json({ message: "Only sellers can be suspended" });
  if (user._id.toString() === req.user._id) {
    return res.status(409).json({ message: "You cannot suspend your own seller account" });
  }
  const now = new Date();
  await users.updateOne(filter, {
    $set: { sellerStatus: "rejected", sellerSuspendedAt: now, sellerSuspendedBy: req.user._id, updatedAt: now },
  });
  const updatedUser = await users.findOne(filter);
  return res.json({ message: "Seller suspended", user: serializeUser(updatedUser) });
}
