import { getDb } from "../../config/db.js";
import { cleanString, escapeRegex, isValidObjectId } from "../../utils/validators.js";
import {
  deleteCategory,
  findCategory,
  insertCategory,
  listCategories,
  listCategoriesForAdmin,
  updateCategory,
} from "./service.js";

const serializeCategory = (category) => ({
  _id: category._id.toString(),
  name: category.name,
  slug: category.slug,
  description: category.description || "",
  image: category.image || "",
  isActive: category.isActive !== false,
  createdAt: category.createdAt || null,
  updatedAt: category.updatedAt || null,
});

function parsePage(query) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const pageSize = Math.min(50, Math.max(1, Number.parseInt(query.limit, 10) || 8));
  return { page, pageSize };
}

function parseCategoryInput(body, partial = false) {
  const input = {};
  if (!partial || body.name !== undefined) {
    input.name = cleanString(body.name, 80);
    if (input.name.length < 2) {
      return { error: "Category name must be at least 2 characters" };
    }
  }
  if (!partial || body.slug !== undefined || body.name !== undefined) {
    const rawSlug = cleanString(body.slug || input.name, 100).toLowerCase();
    input.slug = rawSlug.normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    if (!input.slug || input.slug.length > 80) {
      return { error: "Enter a valid category slug" };
    }
  }
  if (!partial || body.description !== undefined) {
    input.description = cleanString(body.description, 300);
  }
  if (!partial || body.image !== undefined) {
    input.image = cleanString(body.image, 500);
  }
  if (!partial || body.isActive !== undefined) {
    if (typeof body.isActive !== "boolean") return { error: "isActive must be true or false" };
    input.isActive = body.isActive;
  }
  return { input };
}

export async function getPublicCategories(_req, res) {
  const db = await getDb();
  const categories = await listCategories(db);
  return res.json({ categories: categories.map(serializeCategory) });
}

export async function getPopularCategories(_req, res) {
  const db = await getDb();
  const rows = await db.collection("listings").aggregate([
    { $match: { status: { $in: ["approved", "active"] }, isRemoved: { $ne: true }, isDeleted: { $ne: true } } },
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
    { $group: { _id: "$categorySlug", listingCount: { $sum: 1 } } },
    { $sort: { listingCount: -1, _id: 1 } },
    { $limit: 8 },
    { $lookup: { from: "categories", localField: "_id", foreignField: "slug", as: "category" } },
    { $unwind: "$category" },
    { $match: { "category.isActive": { $ne: false } } },
    { $project: {
      _id: "$category._id",
      name: "$category.name",
      slug: "$category.slug",
      description: { $ifNull: ["$category.description", ""] },
      image: { $ifNull: ["$category.image", ""] },
      isActive: { $ne: ["$category.isActive", false] },
      listingCount: 1,
    } },
  ]).toArray();
  return res.json({
    categories: rows.map((category) => ({
      ...serializeCategory(category),
      listingCount: category.listingCount,
    })),
  });
}

export async function getPublicCategory(req, res) {
  const db = await getDb();
  const category = await findCategory(db, req.params.id);
  if (!category || category.isActive === false) return res.status(404).json({ message: "Category not found" });
  return res.json({ category: serializeCategory(category) });
}

export async function getAdminCategories(req, res) {
  const { page, pageSize } = parsePage(req.query);
  const search = cleanString(req.query.search, 80);
  const db = await getDb();
  const { total, categories } = await listCategoriesForAdmin(
    db,
    search ? escapeRegex(search) : "",
    page,
    pageSize,
  );
  return res.json({
    categories: categories.map(serializeCategory),
    page,
    totalPages: Math.ceil(total / pageSize),
    total,
    pageSize,
  });
}

export async function createCategory(req, res) {
  const { input, error } = parseCategoryInput(req.body || {});
  if (error) return res.status(400).json({ message: error });

  const db = await getDb();
  const now = new Date();
  try {
    const result = await insertCategory(db, {
      ...input,
      createdAt: now,
      updatedAt: now,
    });
    const category = await db.collection("categories").findOne({ _id: result.insertedId });
    return res.status(201).json({
      message: "Category created",
      category: serializeCategory(category),
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({ message: "A category with this slug already exists" });
    }
    throw error;
  }
}

export async function editCategory(req, res) {
  if (!isValidObjectId(req.params.id)) {
    return res.status(400).json({ message: "Invalid category ID" });
  }
  const { input, error } = parseCategoryInput(req.body || {}, true);
  if (error) return res.status(400).json({ message: error });
  if (Object.keys(input).length === 0) {
    return res.status(400).json({ message: "No category fields provided" });
  }

  const db = await getDb();
  const existing = await findCategory(db, req.params.id);
  if (!existing) return res.status(404).json({ message: "Category not found" });
  const now = new Date();

  try {
    const result = await updateCategory(db, req.params.id, { ...input, updatedAt: now });
    if (result.matchedCount !== 1) {
      return res.status(404).json({ message: "Category not found" });
    }
    if (input.slug && input.slug !== existing.slug) {
      await db.collection("listings").updateMany(
        { categorySlug: existing.slug },
        { $set: { categorySlug: input.slug, updatedAt: now } },
      );
    }
    const category = await findCategory(db, req.params.id);
    return res.json({ message: "Category updated", category: serializeCategory(category) });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({ message: "A category with this slug already exists" });
    }
    throw error;
  }
}

export async function removeCategory(req, res) {
  if (!isValidObjectId(req.params.id)) {
    return res.status(400).json({ message: "Invalid category ID" });
  }

  const db = await getDb();
  const category = await findCategory(db, req.params.id);
  if (!category) return res.status(404).json({ message: "Category not found" });
  const listingCount = await db.collection("listings").countDocuments({
    $or: [
      { categorySlug: category.slug },
      { categoryId: category._id.toString() },
    ],
  });
  if (listingCount > 0) {
    return res.status(409).json({ message: "Cannot delete a category that has listings" });
  }

  const result = await deleteCategory(db, req.params.id);
  if (result.deletedCount !== 1) {
    return res.status(409).json({ message: "Category changed before it could be deleted" });
  }
  return res.json({ message: "Category deleted" });
}
