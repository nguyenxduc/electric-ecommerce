// Identity check without an outside service: the applicant sends photos of an ID document and a
// selfie, an admin compares them and approves or rejects the shop.
//
// The photos are personal data. They are stored privately, every look by an admin is in the audit
// log, and they are deleted when the shop is rejected, new photos are sent or the account is deleted.
// An approved shop keeps them: they say who is behind it when a buyer was cheated.
import crypto from "node:crypto";
import { prisma } from "../../lib/db.js";
import { AppError } from "../../middleware/error.middleware.js";
import { deletePrivateImage, privateImageUrl, uploadPrivateImage } from "../../lib/cloudinary.js";
import { notifyAdmins } from "../../lib/notify.js";
import { writeAuditLog } from "../audit.service.js";

export const DOCUMENT_KINDS = ["front", "back", "selfie"];
const REQUIRED = ["front", "selfie"]; // a passport has no back
const PROVIDER = "documents";

const photosOf = (row) => row.raw_response?.documents ?? [];

const deletePhotos = async (photos) => {
  const results = await Promise.allSettled(photos.map(deletePrivateImage));
  const failed = results.filter((r) => r.status === "rejected" || !["ok", "not found"].includes(r.value?.result));
  if (failed.length) console.error(`[kyc] ${failed.length} identity photo(s) could not be deleted`);
  return failed.length === 0;
};

/** Deletes the photos of these verifications. The list of a row goes only when its photos are gone. */
const forgetPhotos = async (where) => {
  const rows = await prisma.shopVerification.findMany({ where: { provider: PROVIDER, ...where } });
  let deleted = 0;
  for (const row of rows) {
    if (photosOf(row).length && (await deletePhotos(photosOf(row)))) {
      await prisma.shopVerification.update({ where: { id: row.id }, data: { raw_response: { documents: [] } } });
      deleted += photosOf(row).length;
    }
  }
  return deleted;
};

/** Daily job: photos that should be gone but are not, because Cloudinary or this server was down. */
export const sweepPhotos = () =>
  forgetPhotos({
    OR: [
      { status: { in: ["declined", "expired"] } },
      // An upload that was cut off
      { status: "pending", created_at: { lt: new Date(Date.now() - 3_600_000) } },
      { shop: { OR: [{ deleted_at: { not: null } }, { owner: { deleted_at: { not: null } } }] } },
    ],
  });

/** files: { front: path, back?: path, selfie: path }. `row` is the pending attempt opened for them. */
export const storeDocuments = async (shop, row, files) => {
  const documents = DOCUMENT_KINDS.filter((k) => files[k]).map((kind) => ({
    kind,
    public_id: `kyc/${crypto.randomUUID()}`,
  }));
  await prisma.shopVerification.update({ where: { id: row.id }, data: { raw_response: { documents } } });
  const giveUp = async (error) => {
    const where = { id: row.id };
    // Photos that cannot be deleted now stay listed on the row for the daily job
    if (await deletePhotos(documents)) await prisma.shopVerification.deleteMany({ where });
    else await prisma.shopVerification.updateMany({ where, data: { status: "expired", completed_at: new Date() } });
    throw error;
  };

  const uploads = await Promise.allSettled(documents.map((d) => uploadPrivateImage(files[d.kind], d.public_id)));
  const problem = uploads.find((u) => u.status === "rejected")?.reason;
  // Cloudinary answers 400 when the file is not an image it can read
  if (problem?.http_code === 400) {
    await giveUp(new AppError("One of the photos could not be read. Use JPG, PNG or WebP.", 400));
  }
  if (problem) await giveUp(problem);

  // Not when an admin decided about the shop or deleted the account during the upload
  const saved = await prisma.shopVerification.updateMany({
    where: { id: row.id, status: "pending", shop: { status: "pending", owner: { deleted_at: null } } },
    data: { status: "review" },
  });
  if (saved.count === 0) {
    await giveUp(new AppError("Your application was decided in the meantime. Reload the page.", 409));
  }
  // Photos sent earlier are replaced
  const older = { shop_id: shop.id, id: { lt: row.id }, provider: PROVIDER };
  await prisma.shopVerification.updateMany({
    where: { ...older, status: "review" },
    data: { status: "expired", completed_at: new Date() },
  });
  await forgetPhotos(older);
  await notifyAdmins({
    title: "Identity photos to check",
    message: `The owner of "${shop.name}" sent identity photos. Compare them in Shops, tab "Needs review".`,
    type: "SHOP",
  });
  return { ...row, status: "review" };
};

export const checkDocumentFiles = (files) => {
  const missing = REQUIRED.filter((k) => !files[k]);
  if (missing.length) throw new AppError(`Missing photo: ${missing.join(", ")}`, 400);
};

/** Links to the photos for an admin. They stop working after 5 minutes. */
export const getShopDocuments = async (shopId, audit) => {
  const row = await prisma.shopVerification.findFirst({
    where: { shop_id: BigInt(shopId), provider: PROVIDER, status: { in: ["review", "accepted"] } },
    orderBy: { id: "desc" },
  });
  const documents = row ? photosOf(row) : [];
  if (documents.length) {
    writeAuditLog({ ...audit, action: "SHOP_KYC_VIEW", resource: "shop", resourceId: BigInt(shopId) });
  }
  return {
    submitted_at: documents.length ? row.created_at : null,
    documents: documents.map((d) => ({ kind: d.kind, url: privateImageUrl(d) })),
  };
};

/** The admin decided about the shop: the decision goes on the photos that were waiting. */
export const closeDocumentReview = async (shopId, { approved, reason = null }) => {
  await prisma.shopVerification.updateMany({
    where: { shop_id: shopId, provider: PROVIDER, status: "review" },
    data: {
      status: approved ? "accepted" : "declined",
      decision_reason: reason ? String(reason).slice(0, 500) : null,
      completed_at: new Date(),
    },
  });
  if (!approved) await forgetPhotos({ shop_id: shopId });
};

/** The account is deleted: nothing of the documents may stay. */
export const forgetOwnerDocuments = (ownerId) => forgetPhotos({ shop: { owner_id: BigInt(ownerId) } });
