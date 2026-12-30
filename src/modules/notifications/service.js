import { collectionName } from "./model.js";

export const getCollection = (db) => db.collection(collectionName);

export async function listUserNotifications(db, userId, page, pageSize) {
  const notifications = getCollection(db);
  const filter = { userId };
  const [total, unreadCount, rows] = await Promise.all([
    notifications.countDocuments(filter),
    notifications.countDocuments({ userId, readAt: null }),
    notifications.find(filter).sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * pageSize).limit(pageSize).toArray(),
  ]);
  return { total, unreadCount, rows };
}

export function serializeNotification(notification) {
  return {
    _id: notification._id.toString(),
    type: notification.type || "",
    relatedId: notification.relatedId || "",
    title: notification.title || "",
    message: notification.message || "",
    readAt: notification.readAt || null,
    createdAt: notification.createdAt || null,
  };
}
