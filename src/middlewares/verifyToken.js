import { createRemoteJWKSet, jwtVerify } from "jose";
import { ObjectId } from "mongodb";
import { getCollections } from "../config/db.js";
import { env, getJwksUrl } from "../config/env.js";
import { isValidObjectId } from "../utils/validators.js";

/**
 * Remote JWKS created once at module scope.
 * Better Auth exposes its public signing keys at ${CLIENT_URL}/api/auth/jwks.
 */
const JWKS = createRemoteJWKSet(getJwksUrl());

/**
 * Algorithm allowlist verified against a live Better Auth JWT (default: EdDSA).
 * Section 11: verify issuer, audience, and algorithm explicitly.
 */
export const ALLOWED_JWT_ALGORITHMS = ["EdDSA"];

const findUserByVerifiedId = async (users, userId) => {
  if (typeof userId !== "string" || !userId.trim()) return null;

  if (isValidObjectId(userId)) {
    const byObjectId = await users.findOne({ _id: new ObjectId(userId) });
    if (byObjectId) return byObjectId;
  }

  // Fallback for string-typed _id or explicit id field written by adapter
  return users.findOne({ $or: [{ _id: userId }, { id: userId }] });
};

const sanitizeDbUser = (user) => ({
  _id: user._id.toString(),
  id: user._id.toString(),
  name: user.name || "",
  email: user.email || "",
  image: user.image || "",
  profileImage: user.profileImage || user.image || "",
  role: user.role || "user",
  sellerStatus: user.sellerStatus || null,
  isBanned: user.isBanned === true,
  phone: user.phone || "",
  businessName: user.businessName || "",
  businessDescription: user.businessDescription || "",
  address: user.address || "",
  createdAt: user.createdAt || null,
});

export const verifyToken = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Missing authorization token" });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({ message: "Missing authorization token" });
  }

  let payload;
  try {
    ({ payload } = await jwtVerify(token, JWKS, {
      issuer: env.jwtIssuer,
      audience: env.jwtAudience,
      algorithms: ALLOWED_JWT_ALGORITHMS,
    }));
  } catch {
    return res.status(401).json({ message: "Invalid or expired token" });
  }

  const userId = typeof payload.sub === "string" ? payload.sub : "";
  if (!userId) {
    return res.status(401).json({ message: "Token missing subject claim" });
  }

  const { users } = await getCollections();
  const dbUser = await findUserByVerifiedId(users, userId);

  if (!dbUser) {
    return res.status(401).json({ message: "Account not found" });
  }

  // Authoritative role and account status always come from MongoDB.
  req.user = sanitizeDbUser(dbUser);
  if (req.user.isBanned) {
    return res.status(403).json({ message: "Account suspended" });
  }
  req.authPayload = {
    sub: userId,
    iss: payload.iss,
    aud: payload.aud,
    exp: payload.exp,
  };

  return next();
};
