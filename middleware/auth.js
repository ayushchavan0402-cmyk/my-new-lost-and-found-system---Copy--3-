const jwt = require("jsonwebtoken");
const User = require("../models/User");

function extractCookie(cookieHeader, name) {
  if (!cookieHeader) return null;
  const parts = String(cookieHeader).split(";");
  for (const part of parts) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

/**
 * Extract Bearer token from Authorization header or HttpOnly lf_token cookie.
 */
function extractToken(req) {
  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith("Bearer ")
  ) {
    return req.headers.authorization.split(" ")[1];
  }
  return extractCookie(req.headers.cookie, "lf_token");
}

/**
 * Verify JWT and attach full user document (without password) to req.user.
 */
exports.protect = async (req, res, next) => {
  try {
    const token = extractToken(req);

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Access denied. Please login first.",
      });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id).select("-password");

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Account no longer exists. Please login again.",
      });
    }

    if (user.isBanned) {
      return res.status(403).json({
        success: false,
        message: "Your account has been suspended by an administrator.",
      });
    }

    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired token.",
    });
  }
};

/**
 * Attach user if a valid token is supplied, without rejecting anonymous requests.
 */
exports.optionalAuth = async (req, _res, next) => {
  try {
    const token = extractToken(req);
    if (token) {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(decoded.id).select("-password");
      if (user && !user.isBanned) {
        req.user = user;
      }
    }
  } catch {
    // Ignore invalid optional tokens on public routes
  }
  next();
};

/**
 * Role-based authorization middleware factory (case-insensitive).
 */
function requireRole(...roles) {
  const allowed = roles.map((r) => String(r).trim().toLowerCase());
  return (req, res, next) => {
    const userRole = String(req.user?.role || "").trim().toLowerCase();
    if (!req.user || !allowed.includes(userRole)) {
      return res.status(403).json({
        success: false,
        message: `Access forbidden. Required role: ${roles.join(" or ")}.`,
      });
    }
    next();
  };
}

exports.requireRole = requireRole;
exports.authorize = requireRole;
exports.isAdmin = requireRole("admin");
exports.isStudent = requireRole("student");
