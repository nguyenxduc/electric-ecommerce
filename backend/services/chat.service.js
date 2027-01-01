import { prisma } from "../lib/db.js";

// Loads a chat together with the owning shop's owner_id for permission checks
export const loadChatForAuth = (chatId) =>
  prisma.chat.findUnique({
    where: { id: BigInt(chatId) },
    include: { shop: { select: { owner_id: true } } },
  });

// The buyer, the platform admin (support chats), or the shop owner (shop chats)
export const canAccessChat = (chat, user) => {
  if (chat.user_id.toString() === user.id) return true;
  if (!chat.shop_id) return user.role === "admin";
  return (
    user.role === "admin" ||
    chat.shop?.owner_id?.toString() === user.id
  );
};
