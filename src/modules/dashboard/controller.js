import { getDb } from "../../config/db.js";
import {
  getAdminDashboardStats,
  getBuyerDashboardStats,
  getSellerDashboardStats,
} from "./service.js";

export async function getAdminStats(_req, res) {
  const db = await getDb();
  return res.json({ dashboard: await getAdminDashboardStats(db) });
}

export async function getSellerStats(req, res) {
  const db = await getDb();
  return res.json({ dashboard: await getSellerDashboardStats(db, req.user._id) });
}

export async function getBuyerStats(req, res) {
  const db = await getDb();
  return res.json({ dashboard: await getBuyerDashboardStats(db, req.user._id) });
}
