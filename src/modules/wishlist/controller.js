import { ObjectId } from "mongodb";
import { getDb } from "../../config/db.js";
import { isValidObjectId } from "../../utils/validators.js";
import { getListings, getUsers, readWishlist } from "./service.js";
import { getUserFilter } from "../users/service.js";

export async function getWishlist(req, res) {
  const db = await getDb();
  const listings = await readWishlist(db, req.user._id);
  return res.json({ listings });
}

export async function addWishlistItem(req, res) {
  const listingId = req.params.listingId;
  if (!isValidObjectId(listingId)) return res.status(400).json({ message: "Invalid listing ID" });
  const db = await getDb();
  const listing = await getListings(db).findOne({
    _id: new ObjectId(listingId),
    status: { $in: ["approved", "active"] },
    isRemoved: { $ne: true },
    isDeleted: { $ne: true },
  }, { projection: { _id: 1 } });
  if (!listing) return res.status(404).json({ message: "Listing is not available" });

  const result = await getUsers(db).updateOne(
    {
      $and: [
        getUserFilter(req.user._id),
        { isBanned: { $ne: true } },
      ],
    },
    { $addToSet: { wishlist: listingId }, $set: { updatedAt: new Date() } },
  );
  if (result.matchedCount !== 1) return res.status(404).json({ message: "Account not found" });
  return res.json({ message: "Listing added to wishlist", listingId });
}

export async function removeWishlistItem(req, res) {
  const listingId = req.params.listingId;
  if (!isValidObjectId(listingId)) return res.status(400).json({ message: "Invalid listing ID" });
  const db = await getDb();
  const result = await getUsers(db).updateOne(
    {
      $and: [
        getUserFilter(req.user._id),
        { isBanned: { $ne: true } },
      ],
    },
    { $pull: { wishlist: listingId }, $set: { updatedAt: new Date() } },
  );
  if (result.matchedCount !== 1) return res.status(404).json({ message: "Account not found" });
  return res.json({ message: "Listing removed from wishlist", listingId });
}
