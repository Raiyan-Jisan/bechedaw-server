import { checkDatabase, getStatus } from "./service.js";

export const getServiceStatus = (_req, res) => res.json(getStatus());

export async function getDatabaseStatus(_req, res, next) {
  try {
    return res.json(await checkDatabase());
  } catch (error) {
    return next(error);
  }
}
