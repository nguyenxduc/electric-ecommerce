import { prisma } from "./db.js";
import { ROLES } from "../constants/roles.js";

// Programmatic notification writer, usable from any controller (shop
// approval, new order for seller, ...). Can userId: thong bao chung cho moi nguoi
// dung createNotification (tach mot dong rieng cho tung user).
// Mirrors the shape used by notification.controller.js::createNotification.
// link: duong dan noi bo (bat dau bang "/", khong phai "//") de bam vao thong bao; sai thi bo qua.
export async function notifyUser({ userId = null, title, message, type = "SYSTEM", link = null }) {
  try {
    // Khong ghi dong user_id null: khong ai danh dau da doc rieng duoc (badge ket)
    if (!title || !message || !userId) return null;
    const safeLink =
      typeof link === "string" && link.startsWith("/") && !link.startsWith("//") ? link.slice(0, 500) : null;
    return await prisma.notification.create({
      data: {
        title: String(title).trim(),
        message: String(message).trim(),
        type,
        link: safeLink,
        user_id: userId ? BigInt(userId) : null,
      },
    });
  } catch (error) {
    // Notifications are best-effort; never let them break the main flow.
    console.error("notifyUser error:", error);
    return null;
  }
}

// Gui rieng tung admin, KHONG dung user_id = null: null la broadcast toi moi
// nguoi dung, ke ca nguoi mua.
export async function notifyAdmins({ title, message, type = "SYSTEM" }) {
  try {
    if (!title || !message) return 0;
    const admins = await prisma.user.findMany({
      where: { role: ROLES.ADMIN },
      select: { id: true },
    });
    if (admins.length === 0) return 0;
    const { count } = await prisma.notification.createMany({
      data: admins.map((a) => ({
        title: String(title).trim(),
        message: String(message).trim(),
        type,
        user_id: a.id,
      })),
    });
    return count;
  } catch (error) {
    console.error("notifyAdmins error:", error);
    return 0;
  }
}
