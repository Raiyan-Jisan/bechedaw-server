import { ObjectId } from "mongodb";
import { getDb } from "../../config/db.js";
import { isValidObjectId } from "../../utils/validators.js";
import { getCollection, listUserNotifications, serializeNotification } from "./service.js";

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

export async function listMine(req, res) {
  const pagination = parsePage(req.query);
  if (pagination.error) return res.status(400).json({ message: pagination.error });
  const db = await getDb();
  const result = await listUserNotifications(db, req.user._id, pagination.page, pagination.pageSize);
  return res.json({
    notifications: result.rows.map(serializeNotification),
    unreadCount: result.unreadCount,
    page: pagination.page,
    totalPages: Math.ceil(result.total / pagination.pageSize),
    total: result.total,
    pageSize: pagination.pageSize,
  });
}

export async function markAsRead(req, res) {
  if (!isValidObjectId(req.params.id)) return res.status(404).json({ message: "Notification not found" });
  const db = await getDb();
  const result = await getCollection(db).updateOne(
    { _id: new ObjectId(req.params.id), userId: req.user._id },
    { $set: { readAt: new Date() } },
  );
  if (result.matchedCount !== 1) return res.status(404).json({ message: "Notification not found" });
  return res.json({ message: "Notification marked as read" });
}

export async function markAllAsRead(req, res) {
  const db = await getDb();
  await getCollection(db).updateMany(
    { userId: req.user._id, readAt: null },
    { $set: { readAt: new Date() } },
  );
  return res.json({ message: "Notifications marked as read" });
}
