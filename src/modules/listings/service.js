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
  const pipeline = [
    { $match: filter },
    {
      $lookup: {
        from: "users",
        let: { sellerObjectId: { $convert: { input: "$sellerId", to: "objectId", onError: null, onNull: null } } },
        pipeline: [{ $match: { $expr: { $eq: ["$_id", "$$sellerObjectId"] } } }, { $project: { role: 1, sellerStatus: 1, isBanned: 1 } }],
        as: "seller",
      },
    },
    { $unwind: "$seller" },
    { $match: { "seller.role": "seller", "seller.sellerStatus": "approved", "seller.isBanned": { $ne: true } } },
  ];
  const [facet] = await listings.aggregate([
    ...pipeline,
    {
      $facet: {
        metadata: [{ $count: "total" }],
        rows: [
          { $sort: sort },
          { $skip: (page - 1) * pageSize },
          { $limit: pageSize },
          { $project: { seller: 0 } },
        ],
      },
    },
  ]).toArray();
  return { total: facet?.metadata[0]?.total || 0, rows: facet?.rows || [] };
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

export async function listAdminListings(db, filter, sort, page, pageSize) {
  const listings = getCollection(db);
  const [total, rows] = await Promise.all([
    listings.countDocuments(filter),
    listings.find(filter).sort(sort || { createdAt: -1, _id: -1 })
      .skip((page - 1) * pageSize).limit(pageSize).toArray(),
  ]);
  return { total, rows };
}
