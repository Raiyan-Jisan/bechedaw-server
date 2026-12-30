import { ObjectId } from "mongodb";
import { getUserFilter } from "../users/service.js";
import { collectionName, listingsCollectionName } from "./model.js";

export function getUsers(db) {
  return db.collection(collectionName);
}

export function getListings(db) {
  return db.collection(listingsCollectionName);
}

export async function readWishlist(db, userId) {
  const user = await getUsers(db).findOne(getUserFilter(userId), {
    projection: { wishlist: 1 },
  });
  const ids = Array.isArray(user?.wishlist)
    ? user.wishlist.filter((id) => typeof id === "string" && /^[0-9a-fA-F]{24}$/.test(id))
    : [];
  if (ids.length === 0) return [];

  const rows = await getListings(db).find({
    _id: { $in: ids.map((id) => new ObjectId(id)) },
    status: { $in: ["approved", "active"] },
    isRemoved: { $ne: true },
    isDeleted: { $ne: true },
  }, {
    projection: {
      title: 1,
      description: 1,
      price: 1,
      categorySlug: 1,
      condition: 1,
      location: 1,
      images: 1,
      image: 1,
      isFeatured: 1,
      createdAt: 1,
    },
  }).toArray();
  const byId = new Map(rows.map((listing) => [listing._id.toString(), listing]));
  return ids.map((id) => byId.get(id)).filter(Boolean).map((listing) => ({
    _id: listing._id.toString(),
    title: listing.title || "",
    description: listing.description || "",
    price: listing.price,
    categorySlug: listing.categorySlug || "",
    condition: listing.condition || "",
    location: listing.location || "",
    images: Array.isArray(listing.images) ? listing.images : listing.image ? [listing.image] : [],
    isFeatured: listing.isFeatured === true,
    createdAt: listing.createdAt || null,
  }));
}
