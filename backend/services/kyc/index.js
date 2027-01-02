// Xac minh danh tinh chu shop (KYC) de tu duyet don mo shop.
// Dat -> shop active (he thong duyet); Khong dat -> rejected kem ly do;
// Nghi ngo/loi phia dich vu -> giu pending cho admin xem. Admin van duyet tay duoc.
import crypto from "node:crypto";
import { prisma } from "../../lib/db.js";
import { AppError } from "../../middleware/error.middleware.js";
import { SHOP_STATUS } from "../../constants/status.js";
import { notifyUser } from "../../lib/notify.js";
import { writeAuditLog } from "../audit.service.js";
import { approveShopTx, rejectShopTx, afterApproved, afterRejected } from "../shopLifecycle.service.js";
import * as mock from "./providers/mock.js";
import * as shufti from "./providers/shufti.js";
import { checkDocumentFiles, storeDocuments } from "./documents.js";
import { privateImagesReady } from "../../lib/cloudinary.js";

export const KYC_STATUS = {
  PENDING: "pending",
  ACCEPTED: "accepted",
  DECLINED: "declined",
  REVIEW: "review",
  EXPIRED: "expired",
};

export const KYC_TTL_MINUTES = 30;
export const KYC_MAX_ATTEMPTS_PER_DAY = 3;
// Ket qua ve tre mot chut sau khi het han van nhan (Shufti co the gui sat gio)
const RESULT_GRACE_MINUTES = 10;

const PROVIDERS = { mock, shufti };

/**
 * Che do dang bat: mock | shufti | documents | off. Mac dinh mock de may dev/partner demo duoc.
 * Gia lap cho nguoi dung tu chon "Dat" nen bi tat tren production, tru khi
 * may demo dat KYC_MOCK_ALLOWED=1. Thieu key Shufti -> off (khong lui ve gia lap).
 * documents: photos checked by an admin, needs Cloudinary to store them.
 */
export const getKycMode = (env = process.env) => {
  const mode = (env.KYC_PROVIDER || "mock").trim().toLowerCase();
  if (mode === "mock") {
    return env.NODE_ENV === "production" && env.KYC_MOCK_ALLOWED !== "1" ? "off" : "mock";
  }
  if (mode === "shufti") {
    return shufti.SHUFTI_REQUIRED_ENV.every((k) => env[k]) ? "shufti" : "off";
  }
  if (mode === "documents") return privateImagesReady() ? "documents" : "off";
  return "off";
};

const minutesAgo = (m) => new Date(Date.now() - m * 60_000);

const isExpired = (v) =>
  v.status === KYC_STATUS.PENDING && v.created_at < minutesAgo(KYC_TTL_MINUTES);

const publicView = (v) =>
  v && {
    reference: v.reference,
    status: isExpired(v) ? KYC_STATUS.EXPIRED : v.status,
    decision_reason: v.decision_reason,
    verification_url: v.verification_url,
    created_at: v.created_at,
    completed_at: v.completed_at,
  };

// Danh dau cac lan pending qua han cua shop (lazy, khong can job)
const expireStale = (db, shopId) =>
  db.shopVerification.updateMany({
    where: {
      shop_id: shopId,
      status: KYC_STATUS.PENDING,
      created_at: { lt: minutesAgo(KYC_TTL_MINUTES) },
    },
    data: { status: KYC_STATUS.EXPIRED, completed_at: new Date() },
  });

const findOwnShop = async (ownerId) => {
  const shop = await prisma.shop.findUnique({ where: { owner_id: BigInt(ownerId) } });
  if (!shop || shop.deleted_at) throw new AppError("You don't have a shop application", 404);
  return shop;
};

/** Lan xac minh moi nhat cua shop chu user; Shufti dang cho thi hoi trang thai. */
export const getMyVerification = async (ownerId) => {
  const mode = getKycMode();
  const shop = await findOwnShop(ownerId);
  let latest = await prisma.shopVerification.findFirst({
    where: { shop_id: shop.id },
    orderBy: { created_at: "desc" },
  });
  if (latest?.provider === "shufti" && latest.status === KYC_STATUS.PENDING && mode === "shufti") {
    latest = (await refreshFromShufti(latest)) ?? latest;
  }
  return { mode, shop_status: shop.status, verification: publicView(latest) };
};

// Du phong mat callback: hoi /status cua Shufti. Loi -> giu nguyen, khong nem.
const refreshFromShufti = async (v) => {
  try {
    const payload = await shufti.fetchStatus(v.reference);
    const { outcome, reason } = shufti.mapEvent(payload);
    if (!outcome) return null;
    await applyVerificationResult({
      reference: v.reference,
      outcome,
      reason,
      raw: shufti.summarize(payload),
    });
    return prisma.shopVerification.findUnique({ where: { id: v.id } });
  } catch (err) {
    console.warn(`[kyc] Shufti status check failed (${v.reference}): ${err.message}`);
    return null;
  }
};

/** Opens an attempt for the pending shop of this owner, or returns the open one. At most 3 per shop in 24 h. */
const openAttempt = async (ownerId, mode) => {
  const shop = await findOwnShop(ownerId);
  if (shop.status !== SHOP_STATUS.PENDING) {
    throw new AppError("Only shops under review can be verified", 409);
  }

  const { row, reused } = await prisma.$transaction(async (tx) => {
    // Khoa dong shop: 2 lan bam cung luc khong vuot gioi han / tao 2 lan
    await tx.$queryRaw`SELECT id FROM shops WHERE id = ${shop.id} FOR NO KEY UPDATE`;
    await expireStale(tx, shop.id);
    const open = await tx.shopVerification.findFirst({
      where: { shop_id: shop.id, status: KYC_STATUS.PENDING, provider: mode },
      orderBy: { created_at: "desc" },
    });
    if (open) return { row: open, reused: true };
    const recent = await tx.shopVerification.count({
      where: { shop_id: shop.id, created_at: { gte: minutesAgo(24 * 60) } },
    });
    if (recent >= KYC_MAX_ATTEMPTS_PER_DAY) {
      throw new AppError("Too many verification attempts. Please try again tomorrow.", 429);
    }
    const reference = `KYC${shop.id}T${Date.now()}${crypto.randomBytes(3).toString("hex")}`;
    const created = await tx.shopVerification.create({
      data: { shop_id: shop.id, provider: mode, reference },
    });
    return { row: created, reused: false };
  });
  return { shop, row, reused };
};

const unavailable = (row, err) => {
  console.warn(`[kyc] could not start the verification (${row.reference}): ${err.message}`);
  return new AppError(
    "Identity verification is temporarily unavailable. Your application stays in review and an admin will check it.",
    503,
    { code: "KYC_UNAVAILABLE" }
  );
};

/** files: { front, back, selfie } paths. The photos wait for an admin. */
export const submitMyDocuments = async (owner, files) => {
  const mode = getKycMode();
  if (mode !== "documents") throw new AppError("Identity photos are not enabled", 409);
  checkDocumentFiles(files);
  const { shop, row, reused } = await openAttempt(owner.id, mode);
  if (reused) throw new AppError("Your photos are already being sent", 409);
  try {
    return { mode, verification: publicView(await storeDocuments(shop, row, files)) };
  } catch (err) {
    throw err instanceof AppError ? err : unavailable(row, err);
  }
};

export const startMyVerification = async (owner) => {
  const mode = getKycMode();
  if (!PROVIDERS[mode]) throw new AppError("Identity verification is not enabled", 409);
  const { shop, row, reused } = await openAttempt(owner.id, mode);
  // Lan dang mo (ke ca dang tao do request song song) -> tra lai, khong goi dich vu lan nua
  if (reused) return { mode, verification: publicView(row) };

  try {
    const { verification_url } = await PROVIDERS[mode].createVerification({
      reference: row.reference,
      shop,
      owner,
    });
    const updated = await prisma.shopVerification.update({
      where: { id: row.id },
      data: { verification_url },
    });
    return { mode, verification: publicView(updated) };
  } catch (err) {
    // The attempt does not count
    await prisma.shopVerification.deleteMany({ where: { id: row.id, status: KYC_STATUS.PENDING } });
    throw unavailable(row, err);
  }
};

/**
 * Ghi ket qua xac minh (mot cho cho ca gia lap va Shufti).
 * outcome: accepted | declined | review | cancelled.
 * Goi trung / phat lai -> applied=false, khong doi gi. Shop khong con pending
 * (admin da quyet) -> chi luu ket qua, khong ghi de quyet dinh admin.
 */
export const applyVerificationResult = async ({ reference, outcome, reason = null, raw = null }) => {
  const v = await prisma.shopVerification.findUnique({ where: { reference: String(reference) } });
  if (!v) throw new AppError("Verification not found", 404);
  if (v.status !== KYC_STATUS.PENDING) return { applied: false, status: v.status };
  if (v.created_at < minutesAgo(KYC_TTL_MINUTES + RESULT_GRACE_MINUTES)) {
    await expireStale(prisma, v.shop_id);
    throw new AppError("Verification session has expired", 409);
  }

  const status =
    outcome === "cancelled"
      ? KYC_STATUS.EXPIRED
      : { accepted: KYC_STATUS.ACCEPTED, declined: KYC_STATUS.DECLINED, review: KYC_STATUS.REVIEW }[outcome];
  if (!status) throw new AppError("Invalid verification outcome", 400);

  const result = await prisma.$transaction(async (tx) => {
    const { count } = await tx.shopVerification.updateMany({
      where: { id: v.id, status: KYC_STATUS.PENDING },
      data: {
        status,
        decision_reason: reason ? String(reason).slice(0, 500) : null,
        raw_response: raw ?? undefined,
        completed_at: new Date(),
      },
    });
    if (count === 0) return { applied: false };
    const [locked] = await tx.$queryRaw`
      SELECT status FROM shops WHERE id = ${v.shop_id} FOR NO KEY UPDATE`;
    const shop = await tx.shop.findUnique({ where: { id: v.shop_id } });
    if (locked?.status !== SHOP_STATUS.PENDING || shop.deleted_at) {
      return { applied: true, shop, shopChanged: false };
    }
    if (status === KYC_STATUS.ACCEPTED) {
      await approveShopTx(tx, shop, { approvedBy: null });
      return { applied: true, shop, shopChanged: true };
    }
    if (status === KYC_STATUS.DECLINED) {
      const rejectReason = `Identity verification failed: ${reason || "not specified"}`;
      await rejectShopTx(tx, shop, { reason: rejectReason });
      return { applied: true, shop, shopChanged: true, rejectReason };
    }
    return { applied: true, shop, shopChanged: false };
  });

  if (!result.applied) return { applied: false, status: KYC_STATUS.PENDING };
  const audit = { metadata: { reference: v.reference, provider: v.provider } };
  if (result.shopChanged && status === KYC_STATUS.ACCEPTED) {
    afterApproved(result.shop, { action: "SHOP_AUTO_APPROVE", audit });
  } else if (result.shopChanged && status === KYC_STATUS.DECLINED) {
    afterRejected(result.shop, { reason: result.rejectReason, action: "SHOP_AUTO_REJECT", audit });
  } else if (status === KYC_STATUS.REVIEW && result.shop.status === SHOP_STATUS.PENDING) {
    writeAuditLog({
      userId: null,
      action: "SHOP_KYC_REVIEW",
      resource: "shop",
      resourceId: result.shop.id,
      metadata: { ...audit.metadata, reason },
    });
    notifyUser({
      userId: result.shop.owner_id,
      title: "Identity check needs review",
      message: `We couldn't confirm your identity automatically. An admin will review your shop "${result.shop.name}" shortly.`,
      type: "SHOP",
      link: "/profile?tab=seller",
    });
  }
  return { applied: true, status };
};

/** Trang gia lap gui ket qua. Chi chu shop cua reference, chi khi dang o che do mock. */
export const completeMockVerification = async (userId, { reference, outcome, reason }) => {
  if (getKycMode() !== "mock") throw new AppError("Not found", 404);
  if (!["accepted", "declined", "review"].includes(outcome)) {
    throw new AppError("outcome must be accepted, declined or review", 400);
  }
  const v = await prisma.shopVerification.findUnique({
    where: { reference: String(reference || "") },
    include: { shop: { select: { owner_id: true } } },
  });
  if (!v || v.provider !== "mock") throw new AppError("Verification not found", 404);
  if (v.shop.owner_id !== BigInt(userId)) throw new AppError("Forbidden", 403);
  // The applicant picks this result, so on a public server it must never open a shop by itself
  if (outcome === "accepted" && process.env.NODE_ENV === "production") {
    return applyVerificationResult({
      reference: v.reference,
      outcome: "review",
      reason: "Simulated check passed. An admin must confirm the identity.",
      raw: { simulated: true, outcome },
    });
  }
  return applyVerificationResult({
    reference: v.reference,
    outcome,
    reason: outcome === "accepted" ? null : reason || (outcome === "declined" ? "Document could not be verified" : "Needs manual review"),
    raw: { simulated: true, outcome },
  });
};

/** Callback Shufti: kiem chu ky tren body tho truoc khi tin bat cu gi. */
export const handleShuftiCallback = async (rawBody, signature) => {
  if (getKycMode() !== "shufti") throw new AppError("Not found", 404);
  if (!shufti.verifySignature(rawBody, signature)) throw new AppError("Invalid signature", 401);
  let payload;
  try {
    payload = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : rawBody);
  } catch {
    throw new AppError("Invalid JSON", 400);
  }
  const { outcome, reason } = shufti.mapEvent(payload);
  if (!outcome || !payload.reference) return { applied: false, ignored: payload.event ?? null };
  const v = await prisma.shopVerification.findUnique({ where: { reference: String(payload.reference) } });
  if (!v || v.provider !== "shufti") return { applied: false, ignored: "unknown reference" };
  return applyVerificationResult({ reference: v.reference, outcome, reason, raw: shufti.summarize(payload) });
};

/** Trang thai KYC moi nhat cua nhieu shop (cot Identity o trang admin). */
export const latestVerificationByShop = async (shopIds) => {
  if (!shopIds.length) return new Map();
  const rows = await prisma.shopVerification.findMany({
    where: { shop_id: { in: shopIds } },
    orderBy: { created_at: "desc" },
    distinct: ["shop_id"],
    select: { shop_id: true, status: true, decision_reason: true, created_at: true },
  });
  return new Map(rows.map((r) => [String(r.shop_id), { status: isExpired(r) ? KYC_STATUS.EXPIRED : r.status, decision_reason: r.decision_reason }]));
};
