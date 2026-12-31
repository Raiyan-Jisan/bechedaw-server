const createRoleMiddleware = (...allowedRoles) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ message: "Authentication required" });
  }

  if (!allowedRoles.includes(req.user.role)) {
    return res.status(403).json({
      message: `Access denied. Requires role: ${allowedRoles.join(" or ")}`,
    });
  }

  return next();
};

export const verifyAdmin = createRoleMiddleware("admin");
export const verifyUser = createRoleMiddleware("user");
export const verifyBuyer = createRoleMiddleware("user", "seller");
export const notBanned = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ message: "Authentication required" });
  }
  if (req.user.isBanned) {
    return res.status(403).json({ message: "Account suspended" });
  }
  return next();
};

export const verifyApprovedSeller = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ message: "Authentication required" });
  }

  if (req.user.role !== "seller" || req.user.sellerStatus !== "approved") {
    return res.status(403).json({ message: "An approved seller account is required" });
  }

  return next();
};
export const verifySeller = verifyApprovedSeller;
export const verifyRoles = createRoleMiddleware;
