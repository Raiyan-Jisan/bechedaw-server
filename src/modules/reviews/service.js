import { collectionName } from "./model.js";

export const getCollection = (db) => db.collection(collectionName);
