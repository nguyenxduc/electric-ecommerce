import { prisma } from "./db.js";
import { isTokenRevoked } from "../middleware/auth.middleware.js";

/** True when a user may not (or no longer) use the session behind this token. */
const isStale = (user, role, decoded) =>
  !user || Boolean(user.deleted_at || user.suspended_at) || (user.role || "user") !== role || isTokenRevoked(user, decoded);

/**
 * A socket is authenticated once, at the handshake. Closes those whose account has since changed
 * role, been suspended or deleted, or changed its password. The web app then reconnects with its
 * current token and gets its current rights. Covers every way an account can change, also ones
 * that do not go through this server.
 */
export const disconnectStaleSockets = async (io) => {
  const sockets = [...io.of("/").sockets.values()];
  if (!sockets.length) return 0;
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(sockets.map((s) => s.userId))].map(BigInt) } },
    select: { id: true, role: true, suspended_at: true, deleted_at: true, password_changed_at: true },
  });
  const byId = new Map(users.map((u) => [u.id.toString(), u]));
  const stale = sockets.filter((s) => isStale(byId.get(s.userId), s.userRole, s.tokenPayload));
  stale.forEach((s) => s.disconnect(true));
  return stale.length;
};
