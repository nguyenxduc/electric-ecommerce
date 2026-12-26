// Duyet / tu choi don mo shop. Dung chung cho admin bam tay (shop.controller) va
// tu duyet theo ket qua xac minh danh tinh (services/kyc). Service khong biet
// req/res: audit lay ngu canh qua tham so `audit`.
import { prisma } from "../lib/db.js";
import { ROLES } from "../constants/roles.js";
import { SHOP_STATUS } from "../constants/status.js";
import { notifyUser } from "../lib/notify.js";
import { writeAuditLog } from "./audit.service.js";

/**
 * Duyet shop trong giao dich: active, xoa ly do tu choi, nang chu shop len seller
 * (khong bao gio ha admin dang so huu shop). approvedBy null = he thong tu duyet.
 */
export const approveShopTx = async (tx, shop, { approvedBy = null } = {}) => {
  const updated = await tx.shop.update({
    where: { id: shop.id },
    data: {
      status: SHOP_STATUS.ACTIVE,
      rejection_reason: null,
      approved_at: new Date(),
      approved_by: approvedBy == null ? null : BigInt(approvedBy),
    },
  });
  await tx.user.updateMany({
    where: { id: shop.owner_id, role: { not: ROLES.ADMIN } },
    data: { role: ROLES.SELLER },
  });
  return updated;
};

export const rejectShopTx = (tx, shop, { reason = null } = {}) =>
  tx.shop.update({
    where: { id: shop.id },
    data: {
      status: SHOP_STATUS.REJECTED,
      rejection_reason: reason ? String(reason).trim() : null,
    },
  });

export const approveShop = async (shop, { approvedBy = null, audit = {} } = {}) => {
  const updated = await prisma.$transaction((tx) => approveShopTx(tx, shop, { approvedBy }));
  afterApproved(shop, { action: approvedBy == null ? "SHOP_AUTO_APPROVE" : "SHOP_APPROVE", audit });
  return updated;
};

export const rejectShop = async (shop, { reason = null, audit = {}, action = "SHOP_REJECT" } = {}) => {
  const updated = await prisma.$transaction((tx) => rejectShopTx(tx, shop, { reason }));
  afterRejected(shop, { reason, action, audit });
  return updated;
};

// Audit + thong bao sau khi giao dich commit (fire-and-forget)
export const afterApproved = (shop, { action, audit = {} }) => {
  writeAuditLog({
    userId: audit.userId ?? null,
    action,
    resource: "shop",
    resourceId: shop.id,
    ip: audit.ip,
    userAgent: audit.userAgent,
    metadata: audit.metadata,
  });
  notifyUser({
    userId: shop.owner_id,
    title: "Shop approved 🎉",
    message: `Your shop "${shop.name}" has been approved. You can now manage it from the Seller Dashboard.`,
    type: "SHOP",
    link: "/profile?tab=seller",
  });
};

export const afterRejected = (shop, { reason = null, action, audit = {} }) => {
  writeAuditLog({
    userId: audit.userId ?? null,
    action,
    resource: "shop",
    resourceId: shop.id,
    ip: audit.ip,
    userAgent: audit.userAgent,
    metadata: { reason: reason || null, ...(audit.metadata || {}) },
  });
  notifyUser({
    userId: shop.owner_id,
    title: "Shop application rejected",
    message: `Your shop application "${shop.name}" was rejected${
      reason ? `: ${reason}` : "."
    } You can update your application and resubmit.`,
    type: "SHOP",
    link: "/profile?tab=seller",
  });
};
