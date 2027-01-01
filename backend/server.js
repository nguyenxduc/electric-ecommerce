import dns from "node:dns";
dns.setDefaultResultOrder("ipv4first");

// Cache DNS toàn cục để chống mạng/DNS chập chờn.
// Khi DNS đột ngột fail, vẫn dùng IP đã resolve trước đó (stale-on-error).
const __dnsCache = new Map();
const __DNS_TTL_MS = 5 * 60 * 1000;
const __dnsOriginalLookup = dns.lookup.bind(dns);
const __dnsPatchedLookup = (hostname, optsOrCb, maybeCb) => {
  const cb = typeof optsOrCb === "function" ? optsOrCb : maybeCb;
  const opts = typeof optsOrCb === "function" ? {} : optsOrCb || {};
  const cached = __dnsCache.get(hostname);
  const now = Date.now();
  const fresh = cached && cached.expires > now;
  const serveCached = () => {
    if (opts.all) return cb(null, cached.addresses);
    const first = cached.addresses[0];
    cb(null, first.address, first.family);
  };
  if (fresh) return serveCached();
  __dnsOriginalLookup(hostname, { ...opts, all: true }, (err, addresses) => {
    if (err) {
      if (cached) return serveCached();
      return cb(err);
    }
    __dnsCache.set(hostname, {
      addresses,
      expires: now + __DNS_TTL_MS,
    });
    if (opts.all) return cb(null, addresses);
    cb(null, addresses[0].address, addresses[0].family);
  });
};
dns.lookup = __dnsPatchedLookup;

import express from "express";
import dotenv from "dotenv";
import { createServer } from "http";
import { Server } from "socket.io";
import { ProxyAgent, setGlobalDispatcher } from "undici";
import { prisma } from "./lib/db.js";
import { ACCESS_TOKEN_SECRET } from "./lib/jwtSecret.js";
import { isTokenRevoked } from "./middleware/auth.middleware.js";
BigInt.prototype.toJSON = function () {
  return Number(this);
};
import cookieParser from "cookie-parser";
import authRoutes from "./routes/auth.route.js";
import productRoutes from "./routes/product.route.js";
import cartRoutes from "./routes/cart.route.js";
import couponRoutes from "./routes/coupon.route.js";
import reviewRoutes from "./routes/review.route.js";
import orderRoutes from "./routes/order.route.js";
import customerRoutes from "./routes/customer.route.js";
import categoryRoutes from "./routes/category.route.js";
import subCategoryRoutes from "./routes/subCategory.route.js";
import wishlistRoutes from "./routes/wishlist.route.js";
import filterRoutes from "./routes/filter.route.js";
import paymentRoutes from "./routes/payment.route.js";
import settingRoutes from "./routes/setting.route.js";
import chatRoutes from "./routes/chat.route.js";
import dashboardRoutes from "./routes/dashboard.route.js";
import aiAssistantRoutes from "./routes/aiAssistant.route.js";
import recommendationRoutes from "./routes/recommendation.route.js";
import loyaltyRoutes from "./routes/loyalty.route.js";
import notificationRoutes from "./routes/notification.route.js";
import auditRoutes from "./routes/audit.route.js";
import fraudRoutes from "./routes/fraud.route.js";
import behaviorRoutes from "./routes/behavior.route.js";
import shopRoutes from "./routes/shop.route.js";
import kycRoutes from "./routes/kyc.route.js";
import returnRoutes from "./routes/return.route.js";
import refundRoutes from "./routes/refund.route.js";
import payoutRoutes from "./routes/payout.route.js";
import shipmentRoutes, { shippingRouter } from "./routes/shipment.route.js";
import healthRoutes from "./routes/health.route.js";
import { getLiveness, getReadiness, getMetrics } from "./controllers/health.controller.js";
import invoiceRoutes, { taxRouter } from "./routes/invoice.route.js";
import addressRoutes from "./routes/address.route.js";
import locationRoutes from "./routes/location.route.js";
import productReportRoutes from "./routes/productReport.route.js";
import productQuestionRoutes from "./routes/productQuestion.route.js";
import { startDailyJobsScheduler, stopScheduler } from "./jobs/scheduler.js";
import { startStartupTasks } from "./jobs/startupTasks.js";
import { setIO } from "./lib/io.js";
import { disconnectStaleSockets } from "./lib/socketSessions.js";
import { canAccessChat, loadChatForAuth } from "./services/chat.service.js";

import cors from "cors";
import helmet from "helmet";
import {
  apiLimiter,
  authLimiter,
  aiLimiter,
  rateLimitStatus,
} from "./middleware/rateLimit.middleware.js";
import {
  notFoundHandler,
  errorHandler,
} from "./middleware/error.middleware.js";
import { metricsMiddleware } from "./middleware/metrics.middleware.js";
import { requireScalarBody } from "./middleware/scalarBody.middleware.js";

const app = express();
dotenv.config();

// Sau reverse proxy (Traefik/ingress) dat TRUST_PROXY=<so hop proxy>, vd 1, de
// req.ip lay tu X-Forwarded-For; khong thi moi client chung IP proxy va chung han muc rate limit.
if (process.env.TRUST_PROXY) app.set("trust proxy", Number(process.env.TRUST_PROXY));

const AI_PROXY_URL =
  process.env.AI_HTTP_PROXY ||
  process.env.HTTPS_PROXY ||
  process.env.HTTP_PROXY ||
  "";

if (AI_PROXY_URL) {
  // Route global fetch() traffic (Gemini SDK) through proxy.
  setGlobalDispatcher(new ProxyAgent(AI_PROXY_URL));
  console.log("AI proxy enabled via:", AI_PROXY_URL);
}

const PORT = process.env.PORT || 3000;

// Create HTTP server
const server = createServer(app);

// Probe cho Kubernetes, dat truoc metrics va rate limit: kubelet goi vai giay
// mot lan, khong duoc lam lech so lieu hay bi chan 429.
app.get("/healthz", getLiveness);
app.get("/readyz", getReadiness);
app.get("/metrics", getMetrics);

// Header bảo mật (X-Frame-Options, HSTS, noSniff...). Tắt CSP vì đây là API
// JSON, giao diện do Vite phục vụ riêng; mở CORP cross-origin để frontend ở
// cổng 5173 đọc được response.
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);

app.use(
  cors({
    // CORS_ORIGIN="http://a,http://b" cho moi truong khac (deploy, frontend chay port khac)
    origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(",") : "http://localhost:5173",
    credentials: true,
  })
);

// Chặn payload quá lớn (ảnh upload đi qua multer riêng, không qua đây).
app.use(
  express.json({
    limit: "1mb",
    // Callback KYC can body tho de kiem chu ky Shufti (sha256 tren dung chuoi da gui)
    verify: (req, _res, buf) => {
      if (req.originalUrl.startsWith("/api/kyc/shufti/")) req.rawBody = buf;
    },
  })
);
app.use(express.urlencoded({ extended: false, limit: "1mb" }));
// email/ma coupon/ma reset phai la chuoi, khong de Prisma hieu thanh bo loc
app.use(requireScalarBody);
app.use(cookieParser());

// Dat TRUOC apiLimiter: de ca response bi chan boi rate limit (429) van duoc
// dem vao metrics, neu khong thi luc he thong bi dap manh nhat lai la luc so
// lieu trong nhat.
app.use(metricsMiddleware);

// Giới hạn tần suất: mức chung cho toàn bộ /api, mức chặt hơn cho xác thực
// và cho các endpoint gọi Gemini.
app.use("/api", apiLimiter);

// Routes
app.use("/api/auth", authLimiter, authRoutes);
app.use("/api/products", productRoutes);
app.use("/api/cart", cartRoutes);
app.use("/api/coupons", couponRoutes);
app.use("/api/reviews", reviewRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/customers", customerRoutes);
app.use("/api/wishlist", wishlistRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/sub-categories", subCategoryRoutes);
app.use("/api/filter", filterRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/settings", settingRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/ai-assistant", aiLimiter, aiAssistantRoutes);
app.use("/api/recommendations", recommendationRoutes);
app.use("/api/loyalty", loyaltyRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/audit-logs", auditRoutes);
app.use("/api/fraud", fraudRoutes);
app.use("/api/behavior", behaviorRoutes);
app.use("/api/shops", shopRoutes);
app.use("/api/kyc", kycRoutes);
app.use("/api/returns", returnRoutes);
app.use("/api/refunds", refundRoutes);
app.use("/api/payouts", payoutRoutes);
app.use("/api/shipping", shippingRouter);
app.use("/api/shipments", shipmentRoutes);
app.use("/api/health", healthRoutes);
app.use("/api/invoices", invoiceRoutes);
app.use("/api/tax", taxRouter);
app.use("/api/addresses", addressRoutes);
app.use("/api/locations", locationRoutes);
app.use("/api/product-reports", productReportRoutes);
app.use("/api/product-questions", productQuestionRoutes);

// Phai dung sau moi route: 404 cho endpoint la, roi mot cho duy nhat xu ly loi.
// Express 4 khong tu bat promise reject, nen neu thieu luoi nay thi mot handler
// async nem loi se lam request treo im lang thay vi tra ve loi.
app.use("/api", notFoundHandler);
app.use(errorHandler);

// Setup Socket.io
const io = new Server(server, {
  cors: {
    // CORS_ORIGIN="http://a,http://b" cho moi truong khac (deploy, frontend chay port khac)
    origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(",") : "http://localhost:5173",
    credentials: true,
    methods: ["GET", "POST"],
  },
});
setIO(io);

// Socket.io authentication middleware
io.use(async (socket, next) => {
  try {
    // Try to get token from auth object first, then from headers
    let token = socket.handshake.auth?.token;

    if (!token) {
      const authHeader = socket.handshake.headers.authorization;
      if (authHeader) {
        token = authHeader.replace("Bearer ", "");
      }
    }

    // Also try to get from cookies
    if (!token && socket.handshake.headers.cookie) {
      const cookies = socket.handshake.headers.cookie
        .split(";")
        .reduce((acc, cookie) => {
          const [key, value] = cookie.trim().split("=");
          acc[key] = value;
          return acc;
        }, {});
      token = cookies.accessToken;
    }

    if (!token) {
      return next(new Error("Authentication error: No token provided"));
    }

    const jwt = (await import("jsonwebtoken")).default;
    const secret = ACCESS_TOKEN_SECRET;
    const decoded = jwt.verify(token, secret);

    const userId = decoded.userId?.toString() || decoded.id?.toString();
    if (!userId) {
      return next(new Error("Authentication error: Invalid token payload"));
    }

    // Get user from database to get role
    const user = await prisma.user.findUnique({
      where: { id: BigInt(userId) },
      select: { id: true, role: true, suspended_at: true, deleted_at: true, password_changed_at: true },
    });

    if (!user || user.deleted_at) {
      return next(new Error("Authentication error: User not found"));
    }
    if (user.suspended_at) {
      return next(new Error("Authentication error: Account suspended"));
    }
    if (isTokenRevoked(user, decoded)) {
      return next(new Error("Authentication error: Session revoked"));
    }

    socket.userId = userId;
    socket.userRole = user.role || "user";
    socket.tokenPayload = decoded;
    next();
  } catch (error) {
    console.error("Socket auth error:", error);
    next(new Error("Authentication error: Invalid token"));
  }
});

const SOCKET_RECHECK_MS = 30_000;
setInterval(
  () => disconnectStaleSockets(io).catch((err) => console.error("Socket recheck:", err.message)),
  SOCKET_RECHECK_MS
).unref();

io.on("connection", (socket) => {
  console.log(`User connected: ${socket.userId} (${socket.userRole})`);

  // Join room for user's chat
  socket.join(`user_${socket.userId}`);

  // Join admin room if admin
  if (socket.userRole === "admin") {
    socket.join("admin_room");
  }

  // Same rule as the HTTP API. Checked on every event: chatId comes from the client.
  const requireChatAccess = async (chatId) => {
    const chat = await loadChatForAuth(chatId);
    if (!chat || !canAccessChat(chat, { id: socket.userId, role: socket.userRole })) {
      throw new Error(`User ${socket.userId} has no access to this chat`);
    }
    return chat;
  };

  // Handle sending message
  socket.on("send_message", async (data) => {
    try {
      const { chatId, content } = data;
      const { id } = await requireChatAccess(chatId);

      // Create message in database
      const message = await prisma.message.create({
        data: {
          chat_id: id,
          sender_id: BigInt(socket.userId),
          content: content.trim(),
        },
        include: {
          sender: {
            select: {
              id: true,
              name: true,
              role: true,
              avatar: true,
            },
          },
          chat: {
            select: {
              user_id: true,
            },
          },
        },
      });

      // Update chat updated_at
      await prisma.chat.update({
        where: { id },
        data: { updated_at: new Date() },
      });

      // Emit to chat room (all participants in this chat)
      io.to(`chat_${id}`).emit("new_message", message);

      // If customer sent message, notify ALL admins
      if (socket.userRole !== "admin") {
        // Notify all admins in admin room
        io.to("admin_room").emit("new_chat_message", {
          chatId,
          message,
          chat: message.chat,
        });

        // Also emit a notification event for admin dashboard
        io.to("admin_room").emit("chat_notification", {
          chatId,
          userId: message.chat.user_id,
          message: {
            id: message.id,
            content: message.content,
            sender: message.sender,
            created_at: message.created_at,
          },
        });
      }

      // If admin sent message, notify the customer
      if (socket.userRole === "admin") {
        const chat = await prisma.chat.findUnique({
          where: { id: BigInt(chatId) },
          select: { user_id: true },
        });
        if (chat) {
          // Notify the specific customer
          io.to(`user_${chat.user_id}`).emit("new_chat_message", {
            chatId,
            message,
          });
        }
      }
    } catch (error) {
      console.error("Socket send message error:", error);
      socket.emit("error", { message: "Failed to send message" });
    }
  });

  // Join chat room
  socket.on("join_chat", async (chatId) => {
    try {
      const { id } = await requireChatAccess(chatId);
      socket.join(`chat_${id}`);
    } catch (error) {
      console.error("Socket join chat error:", error.message);
      socket.emit("error", { message: "Failed to join chat" });
    }
  });

  // Leave chat room
  socket.on("leave_chat", (chatId) => {
    socket.leave(`chat_${chatId}`);
  });

  socket.on("disconnect", () => {
    console.log(`User disconnected: ${socket.userId}`);
  });
});

server.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
  console.log(`Rate limit: ${rateLimitStatus()}`);
  // SKIP_BACKGROUND_JOBS=1: server phu (test song song) khong chay job nen trung voi server chinh
  if (process.env.SKIP_BACKGROUND_JOBS !== "1") {
    startStartupTasks();
    startDailyJobsScheduler();
  }
});

// Docker cho 10s truoc SIGKILL: doi job con chay toi da 8s, dong HTTP roi thoat.
let shuttingDown = false;
const shutdown = async (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal}: stopping scheduler and closing server.`);
  await stopScheduler(8000);
  server.close(() => process.exit(0));
  server.closeAllConnections?.();
};
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
