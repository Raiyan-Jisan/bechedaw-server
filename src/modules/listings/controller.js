import { ObjectId } from "mongodb";
import { getDb } from "../../config/db.js";
import {
  cleanString,
  escapeRegex,
  isValidHttpUrl,
  isValidObjectId,
} from "../../utils/validators.js";
import {
  findSellerListing,
  getCollection,
  getListingByIdFilter,
  getOwnerFilter,
  listAdminListings,
  listPublicListings,
  listSellerListings,
} from "./service.js";

const conditions = new Set(["new", "like-new", "used", "refurbished"]);
const publicSorts = {
  price_asc: { price: 1, createdAt: -1 },
  price_desc: { price: -1, createdAt: -1 },
  newest: { createdAt: -1, _id: -1 },
  popular: { views: -1, createdAt: -1, _id: -1 },
};
const adminStatuses = new Set(["pending", "approved", "rejected", "active", "sold"]);
const publicProjection = {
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
  updatedAt: 1,
};

function serializeListing(listing, { admin = false } = {}) {
  const output = {
    _id: listing._id.toString(),
    title: listing.title || "",
    description: listing.description || "",
    price: listing.price,
    categorySlug: listing.categorySlug || "",
    condition: listing.condition || "",
    location: listing.location || "",
    images: Array.isArray(listing.images)
      ? listing.images
      : listing.image
        ? [listing.image]
        : [],
    sellerId: listing.sellerId || "",
    sellerName: listing.sellerName || "",
    isFeatured: listing.isFeatured === true,
    views: Number.isInteger(listing.views) ? listing.views : 0,
    status: listing.status || "",
    isRemoved: listing.isRemoved === true,
    isDeleted: listing.isDeleted === true,
    createdAt: listing.createdAt || null,
    updatedAt: listing.updatedAt || null,
  };
  if (admin) {
    output.sellerEmail = listing.sellerEmail || "";
    output.reviewedBy = listing.reviewedBy || "";
    output.reviewedAt = listing.reviewedAt || null;
    output.removedAt = listing.removedAt || null;
  }
  return output;
}

function parsePage(query) {
  const pageText = query.page === undefined ? "1" : String(query.page);
  const limitText = query.limit === undefined ? "8" : String(query.limit);
  if (!/^[1-9]\d*$/.test(pageText) || !/^[1-9]\d*$/.test(limitText)) {
    return { error: "Page and limit must be positive integers" };
  }
  const page = Number(pageText);
  const pageSize = Number(limitText);
  if (!Number.isSafeInteger(page) || !Number.isSafeInteger(pageSize) || pageSize > 50) {
    return { error: "Page must be valid and limit cannot exceed 50" };
  }
  return { page, pageSize };
}

function parsePrice(value, field) {
  if (value === undefined || value === "") return { value: null };
  const price = Number(value);
  if (!Number.isFinite(price) || price < 0) {
    return { error: `${field} must be a non-negative number` };
  }
  return { value: price };
}

async function sellerCanSell(db, sellerId) {
  if (!isValidObjectId(sellerId)) return false;
  const seller = await db.collection("users").findOne(
    { _id: new ObjectId(sellerId) },
    { projection: { role: 1, sellerStatus: 1, isBanned: 1 } },
  );
  return Boolean(seller &&
    seller.role === "seller" &&
    seller.sellerStatus === "approved" &&
    seller.isBanned !== true);
}

function makeSearchFilter(query) {
  const filter = {
    status: { $in: ["approved", "active"] },
    isRemoved: { $ne: true },
    isDeleted: { $ne: true },
  };
  const search = cleanString(query.search, 100);
  if (search) {
    const expression = { $regex: escapeRegex(search), $options: "i" };
    filter.$or = [{ title: expression }, { description: expression }];
  }

  const featured = cleanString(query.featured, 5);
  if (featured && !["true", "false"].includes(featured)) {
    return { error: "featured must be true or false" };
  }
  if (featured) filter.isFeatured = featured === "true";
  const category = cleanString(query.category, 80);
  if (category) filter.categorySlug = category.toLowerCase();
  const location = cleanString(query.location, 100);
  if (location) filter.location = { $regex: escapeRegex(location), $options: "i" };
  if (query.condition !== undefined && query.condition !== "") {
    const condition = cleanString(query.condition, 30);
    if (!conditions.has(condition)) return { error: "Invalid condition" };
    filter.condition = condition;
  }

  const minPrice = parsePrice(query.minPrice, "minPrice");
  if (minPrice.error) return minPrice;
  const maxPrice = parsePrice(query.maxPrice, "maxPrice");
  if (maxPrice.error) return maxPrice;
  if (minPrice.value !== null || maxPrice.value !== null) {
    filter.price = {};
    if (minPrice.value !== null) filter.price.$gte = minPrice.value;
    if (maxPrice.value !== null) filter.price.$lte = maxPrice.value;
  }
  if (minPrice.value !== null && maxPrice.value !== null && minPrice.value > maxPrice.value) {
    return { error: "minPrice cannot exceed maxPrice" };
  }

  const sortName = query.sort === undefined || query.sort === ""
    ? "newest"
    : cleanString(query.sort, 20);
  if (!Object.hasOwn(publicSorts, sortName)) return { error: "Invalid sort option" };
  return { filter, sort: publicSorts[sortName] };
}

function parseListingInput(body, partial = false) {
  const input = {};
  if (!partial || body.title !== undefined) {
    input.title = cleanString(body.title, 120);
    if (input.title.length < 4) return { error: "Title must be at least 4 characters" };
  }
  if (!partial || body.description !== undefined) {
    input.description = cleanString(body.description, 3000);
    if (input.description.length < 10) {
      return { error: "Description must be at least 10 characters" };
    }
  }
  if (!partial || body.price !== undefined) {
    const price = Number(body.price);
    if (!Number.isSafeInteger(price) || price < 1) {
      return { error: "Price must be a positive whole number in BDT" };
    }
    input.price = price;
  }
  if (!partial || body.categorySlug !== undefined) {
    input.categorySlug = cleanString(body.categorySlug, 80).toLowerCase();
    if (!input.categorySlug) return { error: "A category is required" };
  }
  if (!partial || body.condition !== undefined) {
    input.condition = cleanString(body.condition, 30);
    if (!conditions.has(input.condition)) return { error: "Select a valid condition" };
  }
  if (!partial || body.location !== undefined) {
    input.location = cleanString(body.location, 120);
    if (input.location.length < 2) return { error: "Location must be at least 2 characters" };
  }
  if (!partial || body.images !== undefined) {
    if (!Array.isArray(body.images)) return { error: "Images must be provided as a list" };
    const images = body.images.map((image) => cleanString(image, 2048));
    if (images.length < 1 || images.length > 5 || images.some((image) => !isValidHttpUrl(image))) {
      return { error: "Add between 1 and 5 valid HTTPS image URLs" };
    }
    if (images.some((image) => new URL(image).protocol !== "https:")) {
      return { error: "Listing images must use HTTPS" };
    }
    if (new Set(images).size !== images.length) {
      return { error: "Remove duplicate images" };
    }
    input.images = images;
  }
  return { input };
}

async function categoryExists(db, slug) {
  return Boolean(await db.collection("categories").findOne({ slug }));
}

function pageResponse(res, key, rows, page, pageSize, total, admin = false) {
  return res.json({
    [key]: rows.map((row) => serializeListing(row, { admin })),
    page,
    totalPages: Math.ceil(total / pageSize),
    total,
    pageSize,
  });
}

export async function browseListings(req, res) {
  const pagination = parsePage(req.query);
  if (pagination.error) return res.status(400).json({ message: pagination.error });
  const searchOptions = makeSearchFilter(req.query);
  if (searchOptions.error) return res.status(400).json({ message: searchOptions.error });

  const db = await getDb();
  if (req.query.category) {
    const category = await db.collection("categories").findOne({
      slug: cleanString(req.query.category, 80).toLowerCase(),
    }, { projection: { isActive: 1 } });
    if (!category || category.isActive === false) {
      searchOptions.filter._id = { $exists: false };
    }
  }
  const { total, rows } = await listPublicListings(
    db,
    searchOptions.filter,
    searchOptions.sort,
    pagination.page,
    pagination.pageSize,
  );
  return pageResponse(res, "listings", rows, pagination.page, pagination.pageSize, total);
}

export async function getListingDetails(req, res) {
  if (!isValidObjectId(req.params.id)) {
    return res.status(404).json({ message: "Listing not found" });
  }
  const db = await getDb();
  const filter = {
    _id: new ObjectId(req.params.id),
    status: { $in: ["approved", "active"] },
    isRemoved: { $ne: true },
    isDeleted: { $ne: true },
  };
  const result = await getCollection(db).updateOne(filter, { $inc: { views: 1 } });
  if (result.matchedCount !== 1) {
    return res.status(404).json({ message: "Listing not found" });
  }
  const listing = await getCollection(db).findOne(filter, { projection: publicProjection });
  if (!listing) return res.status(404).json({ message: "Listing not found" });
  if (!await sellerCanSell(db, listing.sellerId)) {
    return res.status(404).json({ message: "Listing not found" });
  }

  let seller = null;
  let sellerRating = { average: 0, count: 0 };
  if (listing.sellerId && isValidObjectId(listing.sellerId)) {
    const sellerRecord = await db.collection("users").findOne(
      { _id: new ObjectId(listing.sellerId) },
      { projection: { name: 1, businessName: 1, profileImage: 1, image: 1 } },
    );
    if (sellerRecord) {
      seller = {
        name: sellerRecord.name || listing.sellerName || "",
        businessName: sellerRecord.businessName || "",
        profileImage: sellerRecord.profileImage || sellerRecord.image || "",
      };
      const [rating] = await db.collection("reviews").aggregate([
        { $match: { $or: [{ sellerId: listing.sellerId }, { listingId: listing._id.toString() }] } },
        { $group: { _id: null, average: { $avg: "$rating" }, count: { $sum: 1 } } },
      ]).toArray();
      if (rating) sellerRating = { average: Math.round(rating.average * 10) / 10, count: rating.count };
    }
  }
  return res.json({
    listing: serializeListing(listing),
    seller: seller || { name: listing.sellerName || "", businessName: "", profileImage: "" },
    sellerRating,
  });
}

export async function getSellerListings(req, res) {
  const pagination = parsePage(req.query);
  if (pagination.error) return res.status(400).json({ message: pagination.error });
  const db = await getDb();
  const { total, rows } = await listSellerListings(
    db,
    req.user,
    pagination.page,
    pagination.pageSize,
  );
  return pageResponse(res, "listings", rows, pagination.page, pagination.pageSize, total);
}

export async function getSellerListing(req, res) {
  if (!isValidObjectId(req.params.id)) {
    return res.status(404).json({ message: "Listing not found" });
  }
  const db = await getDb();
  const listing = await findSellerListing(db, req.params.id, req.user);
  if (!listing) return res.status(404).json({ message: "Listing not found" });
  return res.json({ listing: serializeListing(listing) });
}

export async function createSellerListing(req, res) {
  const { input, error } = parseListingInput(req.body || {});
  if (error) return res.status(400).json({ message: error });
  const db = await getDb();
  if (!await categoryExists(db, input.categorySlug)) {
    return res.status(400).json({ message: "Select an existing category" });
  }

  const now = new Date();
  const listing = {
    ...input,
    sellerId: req.user._id,
    sellerName: req.user.businessName || req.user.name,
    sellerEmail: req.user.email,
    status: "pending",
    isFeatured: false,
    views: 0,
    createdAt: now,
    updatedAt: now,
  };
  const result = await getCollection(db).insertOne(listing);
  return res.status(201).json({
    message: "Listing submitted for review",
    listing: serializeListing({ ...listing, _id: result.insertedId }),
  });
}

export async function editSellerListing(req, res) {
  if (!isValidObjectId(req.params.id)) {
    return res.status(404).json({ message: "Listing not found" });
  }
  const { input, error } = parseListingInput(req.body || {}, true);
  if (error) return res.status(400).json({ message: error });
  if (Object.keys(input).length === 0) {
    return res.status(400).json({ message: "No listing fields provided" });
  }

  const db = await getDb();
  const listing = await findSellerListing(db, req.params.id, req.user);
  if (!listing) return res.status(404).json({ message: "Listing not found" });
  if (listing.status === "sold") {
    return res.status(409).json({ message: "Sold listings cannot be edited" });
  }
  if (input.categorySlug && !await categoryExists(db, input.categorySlug)) {
    return res.status(400).json({ message: "Select an existing category" });
  }

  const changedFields = Object.entries(input).filter(([field, value]) => {
    const existingValue = field === "images" && !Array.isArray(listing.images)
      ? listing.image ? [listing.image] : []
      : listing[field];
    return JSON.stringify(value) !== JSON.stringify(existingValue);
  }).map(([field]) => field);
  const changedSensitiveFields = changedFields.some(
    (field) => field !== "price" && field !== "description",
  );
  const updates = { ...input, updatedAt: new Date() };
  if (
    (listing.status === "rejected" && changedFields.length > 0) ||
    (["approved", "active"].includes(listing.status) && changedSensitiveFields)
  ) {
    updates.status = "pending";
    delete updates.reviewedAt;
    delete updates.reviewedBy;
  }

  const idFilter = getListingByIdFilter(req.params.id);
  const updateDocument = { $set: updates };
  if (updates.status) updateDocument.$unset = { reviewedAt: "", reviewedBy: "" };
  const result = await getCollection(db).updateOne(
    {
      $and: [
        idFilter,
        getOwnerFilter(req.user),
        { status: listing.status },
        { isDeleted: { $ne: true } },
        { isRemoved: { $ne: true } },
      ],
    },
    updateDocument,
  );
  if (result.matchedCount !== 1) {
    return res.status(409).json({ message: "Listing changed before it could be updated" });
  }
  const updatedListing = await findSellerListing(db, req.params.id, req.user);
  return res.json({ message: "Listing updated", listing: serializeListing(updatedListing) });
}

export async function deleteSellerListing(req, res) {
  if (!isValidObjectId(req.params.id)) {
    return res.status(404).json({ message: "Listing not found" });
  }
  const db = await getDb();
  const listing = await findSellerListing(db, req.params.id, req.user);
  if (!listing) return res.status(404).json({ message: "Listing not found" });
  const idFilter = getListingByIdFilter(req.params.id);
  const orders = db.collection("orders");
  const orderCount = await orders.countDocuments({
    $or: [
      { listingId: req.params.id },
      { listingId: new ObjectId(req.params.id) },
    ],
  });

  if (orderCount > 0) {
    const result = await getCollection(db).updateOne(
      { $and: [idFilter, getOwnerFilter(req.user)] },
      { $set: { isDeleted: true, deletedAt: new Date(), updatedAt: new Date() } },
    );
    if (result.matchedCount !== 1) {
      return res.status(409).json({ message: "Listing changed before it could be deleted" });
    }
    return res.json({ message: "Listing archived to preserve order history", softDeleted: true });
  }
  if (listing.status === "sold") {
    return res.status(409).json({ message: "Sold listings cannot be permanently deleted" });
  }
  const result = await getCollection(db).deleteOne({
    $and: [idFilter, getOwnerFilter(req.user)],
  });
  if (result.deletedCount !== 1) {
    return res.status(409).json({ message: "Listing changed before it could be deleted" });
  }
  return res.json({ message: "Listing deleted", softDeleted: false });
}

export async function getAdminListings(req, res) {
  const pagination = parsePage(req.query);
  if (pagination.error) return res.status(400).json({ message: pagination.error });
  const filter = {};
  if (req.query.status && req.query.status !== "all") {
    const status = cleanString(req.query.status, 20);
    if (!adminStatuses.has(status)) return res.status(400).json({ message: "Invalid status" });
    filter.status = status;
  }
  if (req.query.search) {
    const search = escapeRegex(cleanString(req.query.search, 100));
    if (search) {
      const expression = { $regex: search, $options: "i" };
      filter.$or = [{ title: expression }, { sellerEmail: expression }];
    }
  }
  if (req.query.removed === "true") filter.isRemoved = true;
  else if (req.query.removed === "false") filter.isRemoved = { $ne: true };

  const db = await getDb();
  const sortMap = {
    price_asc: { price: 1, _id: -1 },
    price_desc: { price: -1, _id: -1 },
    newest: { createdAt: -1, _id: -1 },
    views: { views: -1, createdAt: -1, _id: -1 },
  };
  const sortName = cleanString(req.query.sort, 20);
  const sort = sortMap[sortName] || sortMap.newest;
  const { total, rows } = await listAdminListings(
    db,
    filter,
    sort,
    pagination.page,
    pagination.pageSize,
  );
  return pageResponse(res, "listings", rows, pagination.page, pagination.pageSize, total, true);
}

async function ensureListingReviewNotification(db, listing, status, reviewedAt) {
  const type = "listing_reviewed";
  const relatedId = `${listing._id.toString()}:${reviewedAt.toISOString()}`;
  return db.collection("notifications").updateOne(
    { type, relatedId },
    {
      $setOnInsert: {
        userId: listing.sellerId,
        type,
        relatedId,
        title: status === "approved" ? "Listing approved" : "Listing needs changes",
        message: status === "approved"
          ? `"${listing.title}" is now available on Bechedaw.`
          : `"${listing.title}" was not approved. Update it and submit it for review again.`,
        readAt: null,
        createdAt: reviewedAt,
      },
    },
    { upsert: true },
  );
}

export async function reviewListing(req, res) {
  const status = cleanString(req.body?.status, 20);
  if (!["approved", "rejected"].includes(status)) {
    return res.status(400).json({ message: "Status must be approved or rejected" });
  }
  if (!isValidObjectId(req.params.id)) {
    return res.status(404).json({ message: "Listing not found" });
  }

  const db = await getDb();
  const id = new ObjectId(req.params.id);
  const listings = getCollection(db);
  const listing = await listings.findOne({ _id: id });
  if (!listing || listing.isRemoved === true || listing.isDeleted === true) {
    return res.status(404).json({ message: "Listing not found" });
  }
  if (listing.status === status && listing.reviewedAt) {
    await ensureListingReviewNotification(db, listing, status, listing.reviewedAt);
    return res.json({ message: `Listing ${status}`, listing: serializeListing(listing, { admin: true }) });
  }
  if (listing.status !== "pending") {
    return res.status(409).json({ message: "Only pending listings can be reviewed" });
  }

  const now = new Date();
  const result = await listings.updateOne(
    { _id: id, status: "pending", isRemoved: { $ne: true }, isDeleted: { $ne: true } },
    { $set: { status, reviewedBy: req.user.email, reviewedAt: now, updatedAt: now } },
  );
  if (result.matchedCount !== 1) {
    return res.status(409).json({ message: "Listing has already been reviewed" });
  }
  const reviewedListing = {
    ...listing,
    status,
    reviewedBy: req.user.email,
    reviewedAt: now,
    updatedAt: now,
  };
  await ensureListingReviewNotification(db, reviewedListing, status, now);
  return res.json({
    message: `Listing ${status}`,
    listing: serializeListing(reviewedListing, { admin: true }),
  });
}

export async function setListingFeatured(req, res) {
  if (typeof req.body?.isFeatured !== "boolean") {
    return res.status(400).json({ message: "isFeatured must be a boolean" });
  }
  if (!isValidObjectId(req.params.id)) {
    return res.status(404).json({ message: "Listing not found" });
  }
  const db = await getDb();
  const result = await getCollection(db).updateOne(
    {
      _id: new ObjectId(req.params.id),
      status: { $in: ["approved", "active"] },
      isRemoved: { $ne: true },
      isDeleted: { $ne: true },
    },
    { $set: { isFeatured: req.body.isFeatured, updatedAt: new Date() } },
  );
  if (result.matchedCount !== 1) {
    return res.status(409).json({ message: "Only active listings can be featured" });
  }
  return res.json({ message: req.body.isFeatured ? "Listing featured" : "Listing unfeatured" });
}

export async function removeAdminListing(req, res) {
  if (!isValidObjectId(req.params.id)) {
    return res.status(404).json({ message: "Listing not found" });
  }
  const db = await getDb();
  const result = await getCollection(db).updateOne(
    {
      _id: new ObjectId(req.params.id),
      isRemoved: { $ne: true },
    },
    {
      $set: {
        isRemoved: true,
        removedAt: new Date(),
        removedBy: req.user.email,
        updatedAt: new Date(),
      },
    },
  );
  if (result.matchedCount !== 1) {
    return res.status(404).json({ message: "Listing not found or already removed" });
  }
  return res.json({ message: "Listing removed from public view" });
}
