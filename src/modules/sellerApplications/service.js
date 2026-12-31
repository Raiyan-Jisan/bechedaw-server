import { ObjectId } from "mongodb";
import { collectionName } from "./model.js";
import { getUserFilter } from "../users/service.js";
import { isValidObjectId } from "../../utils/validators.js";

export const getCollection = (db) => db.collection(collectionName);

export function isValidSellerDocument(buffer, contentType) {
  if (!buffer || buffer.length < 5) return false;
  const header = buffer.subarray(0, 12);
  if (contentType === "image/jpeg") return header.subarray(0, 3).toString("hex") === "ffd8ff";
  if (contentType === "image/png") return header.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
  if (contentType === "image/webp") {
    return header.subarray(0, 4).toString("ascii") === "RIFF" &&
      header.subarray(8, 12).toString("ascii") === "WEBP";
  }
  if (contentType === "application/pdf") {
    return header.subarray(0, 5).toString("ascii") === "%PDF-";
  }
  return false;
}

export function serializeApplication(application) {
  return {
    _id: application._id.toString(),
    userId: application.userId,
    userName: application.userName || "",
    userEmail: application.userEmail || "",
    businessName: application.businessName || "",
    businessDescription: application.businessDescription || "",
    applicationType: application.applicationType || "become-seller",
    status: application.status,
    documentType: application.documentType || null,
    documentSize: application.documentSize || 0,
    createdAt: application.createdAt || null,
    reviewedAt: application.reviewedAt || null,
  };
}

export async function findLatestForUser(db, userId) {
  return getCollection(db).findOne({ userId }, { sort: { createdAt: -1 } });
}

export async function listPending(db, page, pageSize) {
  const applications = getCollection(db);
  const legacySellers = await db.collection("users").find({
    role: "seller",
    sellerStatus: "pending",
    isBanned: { $ne: true },
  }, {
    projection: { name: 1, email: 1, businessName: 1, businessDescription: 1, createdAt: 1 },
  }).toArray();
  const now = new Date();
  await Promise.all(legacySellers.map((seller) => applications.updateOne(
    { userId: seller._id.toString(), applicationType: "registration", status: "pending" },
    {
      $setOnInsert: {
        userId: seller._id.toString(),
        userName: seller.name || "",
        userEmail: seller.email || "",
        businessName: seller.businessName || "",
        businessDescription: seller.businessDescription || "",
        applicationType: "registration",
        status: "pending",
        documentType: null,
        documentSize: 0,
        createdAt: seller.createdAt || now,
        updatedAt: now,
      },
    },
    { upsert: true },
  )));
  const query = { status: "pending" };
  const [total, rows] = await Promise.all([
    applications.countDocuments(query),
    applications.find(query, {
      projection: { document: 0 },
    }).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).toArray(),
  ]);
  return { total, rows };
}

export async function getApplicationById(db, id) {
  if (!isValidObjectId(id)) return null;
  return getCollection(db).findOne({ _id: new ObjectId(id) });
}

export async function createApplication(db, document) {
  return getCollection(db).insertOne(document);
}

export async function updatePendingApplication(db, id, update) {
  return getCollection(db).updateOne(
    { _id: new ObjectId(id), status: "pending" },
    update,
  );
}

export async function updateApplicantStatus(db, application, status) {
  const users = db.collection("users");
  const expectedRole = application.applicationType === "registration" ? "seller" : "user";
  const role = status === "approved" ? "seller" : "user";
  const result = await users.updateOne(
    {
      $and: [
        getUserFilter(application.userId),
        { role: expectedRole, sellerStatus: "pending", isBanned: { $ne: true } },
      ],
    },
    { $set: { role, sellerStatus: status, updatedAt: new Date() } },
  );
  if (result.matchedCount === 1) return result;

  const currentUser = await users.findOne(getUserFilter(application.userId), {
    projection: { role: 1, sellerStatus: 1 },
  });
  if (currentUser?.role === role && currentUser.sellerStatus === status) {
    return { matchedCount: 1 };
  }
  return result;
}

export async function rollbackApplicationReview(db, id, reviewerEmail) {
  return getCollection(db).updateOne(
    { _id: new ObjectId(id), status: { $in: ["approved", "rejected"] }, reviewedBy: reviewerEmail },
    {
      $set: { status: "pending", updatedAt: new Date() },
      $unset: { reviewedAt: "", reviewedBy: "" },
    },
  );
}

export async function ensureReviewNotification(db, application, status) {
  const type = "seller_application_reviewed";
  const relatedId = application._id.toString();
  return db.collection("notifications").updateOne(
    { type, relatedId },
    {
      $setOnInsert: {
        userId: application.userId,
        type,
        relatedId,
        title: status === "approved" ? "Seller application approved" : "Seller application update",
        message: status === "approved"
          ? "Your seller account has been approved."
          : "Your seller application was not approved. You can apply again from your account.",
        readAt: null,
        createdAt: new Date(),
      },
    },
    { upsert: true },
  );
}

export async function getDocumentById(db, id) {
  if (!isValidObjectId(id)) return null;
  return getCollection(db).findOne(
    { _id: new ObjectId(id) },
    { projection: { document: 1, documentType: 1, status: 1 } },
  );
}
