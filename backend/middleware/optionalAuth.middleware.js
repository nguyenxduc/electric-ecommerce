import jwt from "jsonwebtoken";
import { prisma } from "../lib/db.js";
import { ACCESS_TOKEN_SECRET } from "../lib/jwtSecret.js";
import { isTokenRevoked } from "./auth.middleware.js";

/** Sets req.user when Bearer/cookie token is valid; otherwise continues without user. */
export const optionalAuth = async (req, res, next) => {
  try {
    let accessToken;
    if (
      req.headers.authorization &&
      req.headers.authorization.startsWith("Bearer")
    ) {
      accessToken = req.headers.authorization.split(" ")[1];
    } else if (req.cookies?.accessToken) {
      accessToken = req.cookies.accessToken;
    }

    if (!accessToken) {
      return next();
    }

    const secret = ACCESS_TOKEN_SECRET;
    const decoded = jwt.verify(accessToken, secret);
    const userRecord = await prisma.user.findUnique({
      where: { id: BigInt(decoded.userId) },
    });

    // Deleted or suspended account, or a token revoked by a password change: a guest
    if (userRecord && !userRecord.deleted_at && !userRecord.suspended_at && !isTokenRevoked(userRecord, decoded)) {
      req.user = {
        id: userRecord.id.toString(),
        name: userRecord.name,
        email: userRecord.email,
        role: userRecord.role,
        phone: userRecord.phone,
        address: userRecord.address,
      };
    }
    next();
  } catch {
    next();
  }
};
