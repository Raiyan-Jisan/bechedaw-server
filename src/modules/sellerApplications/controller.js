import { getDb } from "../../config/db.js";
import { cleanString } from "../../utils/validators.js";
import { getUserFilter } from "../users/service.js";
import {
  allowedDocumentTypes,
} from "./model.js";
import {
  createApplication,
  ensureReviewNotification,
  findLatestForUser,
  getApplicationById,
  getDocumentById,
  isValidSellerDocument,
  listPending,
  rollbackApplicationReview,
  serializeApplication,
  updateApplicantStatus,
  updatePendingApplication,
} from "./service.js";

export async function getMine(req, res) {
  const db = await getDb();
  const application = await findLatestForUser(db, req.user._id);
  return res.json({
    application: application ? serializeApplication(application) : null,
    sellerStatus: req.user.sellerStatus,
  });
}

export async function submitApplication(req, res) {
  const businessName = cleanString(req.body?.businessName, 100);
  const businessDescription = cleanString(req.body?.businessDescription, 1000);
  if (businessName.length < 2) {
    return res.status(400).json({ message: "Business name must be at least 2 characters" });
  }
  if (businessDescription.length < 10) {
    return res.status(400).json({ message: "Business description must be at least 10 characters" });
  }
  if (!req.file || !allowedDocumentTypes.has(req.file.mimetype)) {
    return res.status(400).json({ message: "Upload a JPG, PNG, WEBP or PDF identity document" });
  }
  if (!isValidSellerDocument(req.file.buffer, req.file.mimetype)) {
    return res.status(400).json({ message: "The uploaded document is not a valid file" });
  }

  const db = await getDb();
  const now = new Date();
  let inserted;
  try {
    inserted = await createApplication(db, {
      userId: req.user._id,
      userName: req.user.name,
      userEmail: req.user.email,
      businessName,
      businessDescription,
      applicationType: "become-seller",
      status: "pending",
      document: req.file.buffer,
      documentType: req.file.mimetype,
      documentSize: req.file.size,
      createdAt: now,
      updatedAt: now,
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({ message: "You already have a pending seller application" });
    }
    throw error;
  }

  const userFilter = getUserFilter(req.user._id);
  try {
    const userUpdate = await db.collection("users").updateOne(
      {
        $and: [
          userFilter,
          { role: "user", sellerStatus: { $in: [null, "rejected"] }, isBanned: { $ne: true } },
        ],
      },
      { $set: { sellerStatus: "pending", businessName, businessDescription, updatedAt: now } },
    );
    if (userUpdate.matchedCount !== 1) {
      await db.collection("sellerApplications").deleteOne({ _id: inserted.insertedId });
      return res.status(409).json({ message: "This account cannot submit a seller application" });
    }
  } catch (error) {
    await db.collection("sellerApplications").deleteOne({ _id: inserted.insertedId });
    throw error;
  }

  const application = {
    _id: inserted.insertedId,
    userId: req.user._id,
    userName: req.user.name,
    userEmail: req.user.email,
    businessName,
    businessDescription,
    applicationType: "become-seller",
    status: "pending",
    documentType: req.file.mimetype,
    documentSize: req.file.size,
    createdAt: now,
  };
  return res.status(201).json({
    message: "Seller application submitted",
    application: serializeApplication(application),
  });
}

export async function listForAdmin(req, res) {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const pageSize = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 8));
  const db = await getDb();
  const { total, rows } = await listPending(db, page, pageSize);
  return res.json({
    applications: rows.map(serializeApplication),
    page,
    totalPages: Math.ceil(total / pageSize),
    total,
    pageSize,
  });
}

export async function getAdminDocument(req, res) {
  const db = await getDb();
  const application = await getDocumentById(db, req.params.id);
  if (!application) {
    return res.status(404).json({ message: "Seller application not found" });
  }
  if (!application.document || !allowedDocumentTypes.has(application.documentType)) {
    return res.status(404).json({ message: "No identity document is attached" });
  }

  const stored = application.document;
  const content = Buffer.isBuffer(stored)
    ? stored
    : stored instanceof Uint8Array
      ? Buffer.from(stored)
      : stored.buffer
        ? Buffer.from(stored.buffer).subarray(0, Number.isInteger(stored.position)
          ? stored.position
          : stored.buffer.byteLength)
      : null;
  if (!content?.length) {
    return res.status(404).json({ message: "Identity document is unavailable" });
  }

  res.set("Content-Type", application.documentType);
  res.set("Content-Disposition", 'inline; filename="seller-application-document"');
  res.set("Cache-Control", "private, no-store");
  res.set("X-Content-Type-Options", "nosniff");
  return res.send(content);
}

export async function reviewApplication(req, res) {
  const status = cleanString(req.body?.status, 20);
  if (!["approved", "rejected"].includes(status)) {
    return res.status(400).json({ message: "Status must be approved or rejected" });
  }

  const db = await getDb();
  const application = await getApplicationById(db, req.params.id);
  if (!application) {
    return res.status(404).json({ message: "Seller application not found" });
  }

  if (application.status === status) {
    const userUpdate = await updateApplicantStatus(db, application, status);
    if (userUpdate.matchedCount !== 1) {
      return res.status(409).json({ message: "Applicant account status has changed" });
    }
    await ensureReviewNotification(db, application, status);
    return res.json({ message: `Seller application ${status}`, application: serializeApplication(application) });
  }
  if (application.status !== "pending") {
    return res.status(409).json({ message: "Seller application has already been reviewed" });
  }

  const now = new Date();
  const update = await updatePendingApplication(db, req.params.id, {
    $set: { status, reviewedBy: req.user.email, reviewedAt: now, updatedAt: now },
  });
  if (update.matchedCount !== 1) {
    return res.status(409).json({ message: "Seller application has already been reviewed" });
  }

  const userUpdate = await updateApplicantStatus(db, application, status);
  if (userUpdate.matchedCount !== 1) {
    await rollbackApplicationReview(db, req.params.id, req.user.email);
    return res.status(409).json({ message: "Applicant account status has changed" });
  }

  const reviewedApplication = { ...application, status, reviewedAt: now };
  await ensureReviewNotification(db, reviewedApplication, status);
  return res.json({
    message: `Seller application ${status}`,
    application: serializeApplication(reviewedApplication),
  });
}
