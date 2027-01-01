import jwt from "jsonwebtoken";
import { prisma } from "../lib/db.js";
import { ACCESS_TOKEN_SECRET } from "../lib/jwtSecret.js";
import { ROLES } from "../constants/roles.js";

export const suspendedMessage = (reason) =>
  `Your account has been suspended${reason ? `: ${reason}` : ""}. Please contact support.`;

// JWT cap truoc lan doi/reset mat khau gan nhat bi thu hoi (moi thiet bi cu phai dang nhap lai).
// iat tinh theo giay: so voi giay cua password_changed_at, token cap cung giay van qua
// (de token moi tra ve ngay sau khi doi mat khau dung duoc).
export const isTokenRevoked = (user, decoded) =>
  Boolean(user?.password_changed_at) &&
  typeof decoded?.iat === "number" &&
  decoded.iat < Math.floor(user.password_changed_at.getTime() / 1000);

export const SESSION_REVOKED = {
  success: false,
  code: "SESSION_REVOKED",
  error: "Your password was changed. Please log in again.",
};

export const protectRoute = async (req, res, next) => {
  try {
    let accessToken;

    if (
      req.headers.authorization &&
      req.headers.authorization.startsWith("Bearer")
    ) {
      accessToken = req.headers.authorization.split(" ")[1];
    } else if (req.cookies.accessToken) {
      accessToken = req.cookies.accessToken;
    }

    if (!accessToken) {
      return res.status(401).json({
        success: false,
        error: "Unauthorized - No access token provided",
      });
    }

    try {
      const secret = ACCESS_TOKEN_SECRET;
      const decoded = jwt.verify(accessToken, secret);
      const userRecord = await prisma.user.findUnique({
        where: { id: BigInt(decoded.userId) },
      });

      if (!userRecord || userRecord.deleted_at) {
        return res.status(401).json({
          success: false,
          error: "User not found",
        });
      }

      // Tai khoan bi admin khoa: token cu cung bi tu choi ngay, khong doi het han
      if (userRecord.suspended_at) {
        return res.status(403).json({
          success: false,
          code: "ACCOUNT_SUSPENDED",
          error: suspendedMessage(userRecord.suspend_reason),
        });
      }
      if (isTokenRevoked(userRecord, decoded)) {
        return res.status(401).json(SESSION_REVOKED);
      }

      req.user = {
        id: userRecord.id.toString(),
        name: userRecord.name,
        email: userRecord.email,
        role: userRecord.role,
        phone: userRecord.phone,
        address: userRecord.address,
      };
      next();
    } catch (error) {
      if (error.name === "TokenExpiredError") {
        return res.status(401).json({
          success: false,
          error: "Unauthorized - Access token expired",
        });
      }
      throw error;
    }
  } catch (error) {
    console.error("Error in protectRoute middleware:", error.message);
    return res.status(401).json({
      success: false,
      error: "Unauthorized - Invalid access token",
    });
  }
};

export const adminRoute = (req, res, next) => {
  if (req.user && req.user.role === ROLES.ADMIN) {
    return next();
  }
  return res.status(403).json({
    success: false,
    error: "Access denied - Admin only",
  });
};

// Requires the caller to be a seller (or admin). For sellers, loads their
// shop and attaches it as req.shop. Does not require the shop to be active —
// a pending/rejected seller still needs to reach their own shop profile.
export const sellerRoute = async (req, res, next) => {
  try {
    if (
      !req.user ||
      (req.user.role !== ROLES.SELLER && req.user.role !== ROLES.ADMIN)
    ) {
      return res.status(403).json({
        success: false,
        error: "Access denied - Seller only",
      });
    }

    if (req.user.role === ROLES.SELLER) {
      const shop = await prisma.shop.findUnique({
        where: { owner_id: BigInt(req.user.id) },
      });
      if (!shop || shop.deleted_at) {
        return res.status(403).json({
          success: false,
          error: "No shop found for this account",
        });
      }
      req.shop = shop;
    }

    next();
  } catch (error) {
    console.error("Error in sellerRoute middleware:", error.message);
    return res.status(500).json({
      success: false,
      error: "Authorization check failed",
    });
  }
};
