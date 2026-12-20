-- Broadcast kieu cu (user_id NULL) khong danh dau "da doc" rieng tung nguoi duoc:
-- "Mark all as read" bo qua chung nen badge ket mai. Tach moi dong thanh mot ban
-- rieng cho tung user dang hoat dong (cung tap user ma createNotification dung),
-- giu nguyen noi dung, link, trang thai doc va thoi diem tao; roi xoa dong cu.
INSERT INTO "notifications" ("user_id", "title", "message", "type", "link", "is_read", "created_at", "read_at")
SELECT u."id", n."title", n."message", n."type", n."link", n."is_read", n."created_at", n."read_at"
FROM "notifications" n
CROSS JOIN "users" u
WHERE n."user_id" IS NULL
  AND u."deleted_at" IS NULL
  AND u."suspended_at" IS NULL;

DELETE FROM "notifications" WHERE "user_id" IS NULL;
