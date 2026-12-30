import { getDb } from "../../config/db.js";
import { serviceName } from "./model.js";

export const getStatus = () => ({
  service: serviceName,
  status: "ok",
  timestamp: new Date().toISOString(),
});

export async function checkDatabase() {
  const db = await getDb();
  await db.command({ ping: 1 });
  return {
    status: "ok",
    database: "connected",
    timestamp: new Date().toISOString(),
  };
}
