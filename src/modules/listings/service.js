import { ObjectId } from "mongodb";
import { isValidObjectId } from "../../utils/validators.js";
import { collectionName } from "./model.js";

export const getCollection = (db) => db.collection(collectionName);

export function getListingByIdFilter(id) {
  return isValidObjectId(id) ? { _id: new ObjectId(id) } : null;
}

export function getOwnerFilter(user) {
  return {
    $or: [
      { sellerId: user._id },
      { sellerEmail: user.email },
    ],
  };
}

export async function listPublicListings(db, filter, sort, page, pageSize) {
  const listings = getCollection(db);
  const [total, rows] = await Promise.all([
    listings.countDocuments(filter),
    listings.find(filter, {
      projection: {
        title: 1,
        description: 1,
        price: 1,
        categorySlug: 1,
        condition: 1,
        location: 1,
        images: 1,
        image: 1,
        sellerId: 1,
        sellerName: 1,
        isFeatured: 1,
        views: 1,
        createdAt: 1,
      },
    }).sort(sort).skip((page - 1) * pageSize).limit(pageSize).toArray(),
  ]);
  return { total, rows };
}

export async function listSellerListings(db, user, page, pageSize) {
  const listings = getCollection(db);
  const filter = {
    $and: [
      getOwnerFilter(user),
      { isDeleted: { $ne: true } },
      { isRemoved: { $ne: true } },
    ],
  };
  const [total, rows] = await Promise.all([
    listings.countDocuments(filter),
    listings.find(filter).sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * pageSize).limit(pageSize).toArray(),
  ]);
  return { total, rows };
}

export async function findSellerListing(db, id, user) {
  const idFilter = getListingByIdFilter(id);
  if (!idFilter) return null;
  return getCollection(db).findOne({
    $and: [
      idFilter,
      getOwnerFilter(user),
      { isDeleted: { $ne: true } },
      { isRemoved: { $ne: true } },
    ],
  });
}

export async function listAdminListings(db, filter, page, pageSize) {
  const listings = getCollection(db);
  const [total, rows] = await Promise.all([
    listings.countDocuments(filter),
    listings.find(filter).sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * pageSize).limit(pageSize).toArray(),
  ]);
  return { total, rows };
}
