import { getDb } from "../../config/db.js";

export const getStatus = () => ({
  service: "Bechedaw.com API",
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
