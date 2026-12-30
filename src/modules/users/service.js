import { ObjectId } from "mongodb";
import { collectionName } from "./model.js";
import { isValidObjectId } from "../../utils/validators.js";

export const getCollection = (db) => db.collection(collectionName);

export const getUserFilter = (id) => {
  const candidates = [{ _id: id }, { id }];
  if (isValidObjectId(id)) candidates.unshift({ _id: new ObjectId(id) });
  return { $or: candidates };
};
