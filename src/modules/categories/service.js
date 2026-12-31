import { ObjectId } from "mongodb";
import { isValidObjectId } from "../../utils/validators.js";
import { collectionName } from "./model.js";

export const getCollection = (db) => db.collection(collectionName);

export function getCategoryFilter(id) {
  return isValidObjectId(id)
    ? { _id: new ObjectId(id) }
    : { slug: id };
}

export async function listCategories(db) {
  return getCollection(db).find({ isActive: { $ne: false } }).sort({ name: 1 }).toArray();
}

export async function listCategoriesForAdmin(db, query, page, pageSize) {
  const filter = {};
  if (query) {
    const expression = { $regex: query, $options: "i" };
    filter.$or = [{ name: expression }, { slug: expression }];
  }
  const [total, categories] = await Promise.all([
    getCollection(db).countDocuments(filter),
    getCollection(db).find(filter).sort({ name: 1 })
      .skip((page - 1) * pageSize).limit(pageSize).toArray(),
  ]);
  return { total, categories };
}

export async function findCategory(db, id) {
  return getCollection(db).findOne(getCategoryFilter(id));
}

export async function insertCategory(db, category) {
  return getCollection(db).insertOne(category);
}

export async function updateCategory(db, id, updates) {
  return getCollection(db).updateOne(
    { _id: new ObjectId(id) },
    { $set: updates },
  );
}

export async function deleteCategory(db, id) {
  return getCollection(db).deleteOne({ _id: new ObjectId(id) });
}
