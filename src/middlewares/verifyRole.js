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
export const verifySeller = createRoleMiddleware("seller");
export const verifyRoles = createRoleMiddleware;
