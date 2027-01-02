import { BANKS } from "../constants/banks.js";
import {
  ProductCode,
  IpnSuccess,
  IpnFailChecksum,
  IpnOrderNotFound,
  IpnInvalidAmount,
  InpOrderAlreadyConfirmed,
  IpnUnknownError,
} from "vnpay";
import { prisma } from "../lib/db.js";
import { ORDER_STATUS, PAYMENT_STATUS } from "../constants/status.js";
import { expectedGatewayVnd, resolveGatewayVndAmount } from "../lib/gatewayAmount.js";
import crypto from "crypto";
import { asyncHandler } from "../middleware/error.middleware.js";
import { getSettingNumber } from "../lib/settings.js";
import { momoCredentials } from "../lib/momo.js";
import { availablePaymentMethods } from "../services/paymentMethod.service.js";
import {
  VNPAY_REQUIRED_ENV,
  VNPAY_MIN_AMOUNT_VND,
  hasVnpayConfig,
  vnpayInstance,
} from "../lib/vnpay.js";
import {
  settleGatewayPayment,
  confirmVnpayCallback,
  VNPAY_RESULT,
} from "../services/payment.service.js";

const buildClientIp = req => {
  const forwarded = req.headers["x-forwarded-for"];
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  const ip = (req.socket?.remoteAddress || "").replace("::ffff:", "");
  // VNPay ghi IP IPv4; localhost IPv6 (::1) doi ve 127.0.0.1
  return !ip || ip === "::1" ? "127.0.0.1" : ip;
};

// Helper function to get setting value by key
const getSettingValue = async (key, defaultValue = null) => {
  try {
    const setting = await prisma.setting.findFirst({
      where: {
        key,
        deleted_at: null,
      },
    });
    if (!setting) return defaultValue;
    
    // Parse based on data type
    if (setting.data_type === "number") {
      return Number(setting.value);
    } else if (setting.data_type === "boolean") {
      return setting.value === "true";
    } else if (setting.data_type === "json") {
      try {
        return JSON.parse(setting.value);
      } catch {
        return setting.value;
      }
    }
    return setting.value;
  } catch (error) {
    console.error(`Error getting setting ${key}:`, error);
    return defaultValue;
  }
};

export const getPaymentMethods = asyncHandler(async (_req, res) => {
  res.json({ success: true, data: { methods: await availablePaymentMethods() } });
});

// GET /api/payments/banks - banks a refund or payout can be sent to
export const getBanks = (_req, res) => {
  res.set("Cache-Control", "public, max-age=86400").json({ success: true, data: BANKS });
};

export const createVnpayPayment = asyncHandler(async (req, res) => {
  if (!hasVnpayConfig()) {
    return res.status(503).json({
      message: "VNPay payment is not configured",
      required: VNPAY_REQUIRED_ENV,
    });
  }

  const { orderInfo, bankCode, order_group_id } = req.body || {};
  if (order_group_id == null || order_group_id === "") {
    return res.status(400).json({ message: "order_group_id is required" });
  }

  // Amount is always derived server-side from the checkout total (sum of
  // still-active suborders - cancelled ones are not charged) - never
  // trusted from the client body.
  const orderGroup = await prisma.orderGroup.findFirst({
    where: { id: BigInt(order_group_id), deleted_at: null },
  });
  if (!orderGroup) {
    return res.status(404).json({ message: "Order group not found" });
  }
  if (orderGroup.user_id.toString() !== req.user.id) {
    return res.status(403).json({ message: "Not authorized" });
  }
  // Checkout da tra roi thi khong tao link thu tien lan hai
  const alreadyPaid = await prisma.payment.findFirst({
    where: { order_group_id: orderGroup.id, status: PAYMENT_STATUS.PAID },
    select: { id: true },
  });
  if (alreadyPaid) {
    return res.status(400).json({ message: "This checkout is already paid" });
  }
  const activeAgg = await prisma.order.aggregate({
    _sum: { total_amount: true },
    where: {
      order_group_id: orderGroup.id,
      deleted_at: null,
      status: {
        notIn: [ORDER_STATUS.CANCELLED, ORDER_STATUS.RETURNED],
      },
    },
  });
  const numericAmount = Number(activeAgg._sum.total_amount || 0);
  if (!numericAmount || numericAmount <= 0) {
    return res.status(400).json({ message: "Invalid amount" });
  }

  let vndAmount;
  try {
    vndAmount = resolveGatewayVndAmount(numericAmount);
  } catch (err) {
    return res.status(err.status || 400).json({
      message: err.message,
      code: err.code,
      minVnd: err.minVnd,
      minUsd: err.minUsd,
      amountVnd: err.amountVnd,
    });
  }

  if (vndAmount < VNPAY_MIN_AMOUNT_VND) {
    return res.status(400).json({
      message: `VNPay requires at least ${VNPAY_MIN_AMOUNT_VND.toLocaleString("vi-VN")}₫. Use COD or add more items.`,
      code: "VNPAY_MIN_AMOUNT",
      minVnd: VNPAY_MIN_AMOUNT_VND,
      amountVnd: vndAmount,
    });
  }

  // Ma giao dich duy nhat (cot txn_ref unique), chi chu va so theo quy dinh VNPay
  const txnRef = `G${orderGroup.id}T${Date.now()}${crypto.randomInt(100, 1000)}`;
  const clientIp = buildClientIp(req);
  const returnUrl =
    process.env.VNP_RETURN_URL ||
    `${process.env.FRONTEND_URL || "http://localhost:5173"}/payment-result`;

  const vnpay = vnpayInstance();
  // The vnpay library requires its own vnp_-prefixed field names and
  // multiplies vnp_Amount by 100 internally - passing camelCase fields (as
  // this used to) left vnp_Amount/vnp_TxnRef undefined and produced a
  // broken payment URL for every VNPay checkout.
  const paymentUrl = vnpay.buildPaymentUrl({
    vnp_Amount: vndAmount,
    vnp_TxnRef: txnRef,
    vnp_BankCode: bankCode || undefined,
    vnp_OrderInfo: orderInfo || `Payment for order ${orderGroup.group_number}`,
    vnp_OrderType: ProductCode.Other,
    vnp_Locale: "vn",
    vnp_ReturnUrl: returnUrl,
    vnp_IpAddr: clientIp,
  });

  // Luu payment de IPN/return tim theo txn_ref va doi chieu so tien VND
  await prisma.payment.create({
    data: {
      order_group_id: orderGroup.id,
      provider: "vnpay",
      amount: numericAmount,
      currency: "USD",
      status: PAYMENT_STATUS.PENDING,
      txn_ref: txnRef,
      amount_vnd: vndAmount,
      pay_url: paymentUrl,
    },
  });

  res.json({ paymentUrl, txnRef, orderId: txnRef });
});

// VNPay goi IPN (GET) tu may chu cua ho. Luon tra 200 + JSON { RspCode, Message }
// dung bang ma cua VNPay; VNPay retry khi khong nhan duoc phan hoi hop le.
export const vnpayIpnHandler = async (req, res) => {
  try {
    const { result } = await confirmVnpayCallback(req.query);
    const body = {
      [VNPAY_RESULT.BAD_SIGNATURE]: IpnFailChecksum,
      [VNPAY_RESULT.NOT_FOUND]: IpnOrderNotFound,
      [VNPAY_RESULT.BAD_AMOUNT]: IpnInvalidAmount,
      [VNPAY_RESULT.ALREADY_CONFIRMED]: InpOrderAlreadyConfirmed,
      [VNPAY_RESULT.CONFIRMED]: IpnSuccess,
    }[result] ?? IpnUnknownError;
    if (result === VNPAY_RESULT.BAD_SIGNATURE || result === VNPAY_RESULT.BAD_AMOUNT) {
      console.warn(`[vnpay-ipn] Tu choi callback: ${result}`, { txnRef: req.query?.vnp_TxnRef });
    }
    return res.status(200).json(body);
  } catch (error) {
    console.error("[vnpay-ipn]", error);
    return res.status(200).json(IpnUnknownError);
  }
};

// Trang /payment-result goi kem nguyen query VNPay tra ve. Chu ky dung thi ghi ket
// qua nhu IPN (may dev khong co URL public cho IPN), roi tra trang thai that tu DB
// - trang ket qua khong tin vnp_ResponseCode tren URL.
export const vnpayReturnHandler = asyncHandler(async (req, res) => {
  const { result, payment } = await confirmVnpayCallback(req.query);
  if (result === VNPAY_RESULT.BAD_SIGNATURE) {
    return res.status(400).json({ success: false, error: "Invalid signature" });
  }
  if (result === VNPAY_RESULT.NOT_FOUND) {
    return res.status(404).json({ success: false, error: "Payment not found" });
  }
  if (result === VNPAY_RESULT.BAD_AMOUNT) {
    return res.status(400).json({ success: false, error: "Amount mismatch" });
  }
  const group = await prisma.orderGroup.findUnique({
    where: { id: payment.order_group_id },
    select: { group_number: true },
  });
  return res.json({
    success: true,
    data: {
      status: payment.status,
      order_group_id: payment.order_group_id.toString(),
      group_number: group?.group_number ?? null,
      amount: Number(payment.amount),
      amount_vnd: payment.amount_vnd,
      response_code: req.query?.vnp_ResponseCode ?? null,
    },
  });
});

export const createMomoPayment = async (req, res) => {
  try {
    const {
      orderInfo,
      order_group_id: rawGroupId,
      // legacy client field names kept as fallbacks during transition
      orderId: legacyOrderId,
      orderNumber: legacyOrderNumber,
    } = req.body || {};

    const groupId = rawGroupId ?? legacyOrderId;
    if (groupId == null || groupId === "") {
      return res.status(400).json({ message: "order_group_id is required" });
    }

    // Amount is always derived server-side from the checkout total —
    // never trusted from the client body.
    const orderGroup = await prisma.orderGroup.findFirst({
      where: { id: BigInt(groupId), deleted_at: null },
    });
    if (!orderGroup) {
      return res.status(404).json({ message: "Order group not found" });
    }
    if (orderGroup.user_id.toString() !== req.user.id) {
      return res.status(403).json({ message: "Not authorized" });
    }
    // Checkout da tra roi thi khong tao link thu tien lan hai
    const alreadyPaid = await prisma.payment.findFirst({
      where: { order_group_id: orderGroup.id, status: PAYMENT_STATUS.PAID },
      select: { id: true },
    });
    if (alreadyPaid) {
      return res.status(400).json({ message: "This checkout is already paid" });
    }

    // Amount = sum of the checkout's still-active suborders (a cancelled
    // suborder must not be charged).
    const activeAgg = await prisma.order.aggregate({
      _sum: { total_amount: true },
      where: {
        order_group_id: orderGroup.id,
        deleted_at: null,
        status: {
            notIn: [ORDER_STATUS.CANCELLED, ORDER_STATUS.RETURNED],
          },
      },
    });
    const numericAmount = Number(activeAgg._sum.total_amount || 0);
    if (!numericAmount || numericAmount <= 0) {
      return res
        .status(400)
        .json({ message: "Nothing left to pay in this checkout" });
    }
    const internalOrderNumber = legacyOrderNumber || orderGroup.group_number;

    let vndAmount;
    try {
      vndAmount = resolveGatewayVndAmount(numericAmount);
    } catch (err) {
      return res.status(err.status || 400).json({
        message: err.message,
        code: err.code,
        minVnd: err.minVnd,
        minUsd: err.minUsd,
        amountVnd: err.amountVnd,
      });
    }

    const creds = momoCredentials();
    if (!creds) {
      return res.status(503).json({ message: "MoMo payment is not configured" });
    }
    const { partnerCode, accessKey, secretKey } = creds;
    const endpoint =
      process.env.MOMO_ENDPOINT || "https://test-payment.momo.vn/v2/gateway/api/create";

    const requestId = `${partnerCode}${Date.now()}`;
    const momoOrderId = requestId;
    const requestType = "captureWallet";
    const extraData = "";
    const frontendBase = process.env.FRONTEND_URL || "http://localhost:5173";
    const redirectBase =
      process.env.MOMO_REDIRECT_URL || `${frontendBase}/payment-result`;
    const redirectUrl = `${redirectBase}${
      redirectBase.includes("?") ? "&" : "?"
    }method=momo&order=${encodeURIComponent(
      internalOrderNumber || ""
    )}&orderGroupId=${encodeURIComponent(
      orderGroup.id.toString()
    )}&requestId=${encodeURIComponent(requestId)}`;
    const ipnUrl =
      process.env.MOMO_IPN_URL || `${process.env.BACKEND_URL || "http://localhost:3000"}/api/payments/momo-ipn`;
    const finalOrderInfo = orderInfo || `Payment for order ${momoOrderId}`;

    const rawSignature =
      `accessKey=${accessKey}` +
      `&amount=${vndAmount}` +
      `&extraData=${extraData}` +
      `&ipnUrl=${ipnUrl}` +
      `&orderId=${momoOrderId}` +
      `&orderInfo=${finalOrderInfo}` +
      `&partnerCode=${partnerCode}` +
      `&redirectUrl=${redirectUrl}` +
      `&requestId=${requestId}` +
      `&requestType=${requestType}`;

    const signature = crypto
      .createHmac("sha256", secretKey)
      .update(rawSignature)
      .digest("hex");

    const requestBody = {
      partnerCode,
      accessKey,
      requestId,
      amount: `${vndAmount}`,
      orderId: momoOrderId,
      orderInfo: finalOrderInfo,
      redirectUrl,
      ipnUrl,
      extraData,
      requestType,
      signature,
      lang: "vi",
    };

    const momoRes = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestBody),
    });
    const momoData = await momoRes.json();

    if (!momoRes.ok || momoData.resultCode !== 0) {
      return res.status(400).json({
        message: momoData?.message || "Failed to create MoMo payment",
        resultCode: momoData?.resultCode,
      });
    }

    // Persist payment so IPN callback can update status later.
    await prisma.payment.create({
      data: {
        order_group_id: orderGroup.id,
        provider: "momo",
        amount: numericAmount,
        currency: "USD",
        status: PAYMENT_STATUS.PENDING,
        momo_order_id: momoOrderId,
        momo_request_id: requestId,
        // MoMo tra IPN bang VND: luu dung so da gui de doi chieu
        amount_vnd: vndAmount,
        pay_url: momoData.payUrl || null,
        deeplink: momoData.deeplink || null,
        qr_code_url: momoData.qrCodeUrl || null,
        signature,
        extra_data: extraData,
        result_code: momoData.resultCode,
        message: momoData.message,
        raw_response: momoData,
      },
    });

    res.json({
      qrUrl: momoData.qrCodeUrl || "",
      payUrl: momoData.payUrl || "",
      deeplink: momoData.deeplink || "",
      orderId: momoOrderId,
      requestId,
      amount: numericAmount,
      orderInfo: finalOrderInfo,
      partnerCode,
      resultCode: momoData.resultCode,
      message: momoData.message,
    });
  } catch (error) {
    if (error?.status === 400) {
      return res.status(400).json({
        message: error.message,
        code: error.code,
      });
    }
    res.status(500).json({
      message: "Failed to create MoMo payment",
      error: error?.message,
    });
  }
};

// Nguoi mua bam "Pay now" cho checkout MoMo chua tra. createMomoPayment chi chan
// don da huy, nen o day kiem them: con pending, chua co payment paid, chua qua
// han giu cho (cung quy tac voi jobs/expireUnpaidOrders.js) roi moi tao lai.
export const retryMomoPayment = asyncHandler(async (req, res) => {
  const rawId = String(req.body?.order_group_id ?? "");
  if (!/^\d+$/.test(rawId)) {
    return res.status(400).json({ message: "order_group_id is required" });
  }
  const group = await prisma.orderGroup.findFirst({
    where: { id: BigInt(rawId), deleted_at: null },
    select: {
      id: true,
      user_id: true,
      orders: {
        where: { deleted_at: null },
        select: { status: true, payment_method: true, created_at: true },
      },
      payments: { where: { status: PAYMENT_STATUS.PAID }, select: { id: true } },
    },
  });
  if (!group) {
    return res.status(404).json({ message: "Order group not found" });
  }
  if (group.user_id.toString() !== req.user.id) {
    return res.status(403).json({ message: "Not authorized" });
  }
  const live = group.orders.filter(
    o => o.status !== ORDER_STATUS.CANCELLED && o.status !== ORDER_STATUS.RETURNED
  );
  if (
    !live.length ||
    group.payments.length ||
    live.some(o => o.status !== ORDER_STATUS.PENDING || o.payment_method === "cod")
  ) {
    return res
      .status(400)
      .json({ message: "This order is no longer awaiting payment" });
  }
  const minutes = await getSettingNumber("order_payment_timeout_minutes", 30);
  const cutoff = Date.now() - minutes * 60 * 1000;
  if (live.some(o => o.created_at.getTime() < cutoff)) {
    return res
      .status(400)
      .json({ message: "The payment window for this order has expired" });
  }

  // Huy link cu de chi con mot link dang cho. Neu khach van tra qua link cu,
  // IPN van ghi PAID vi chi bo qua ban ghi da paid.
  await prisma.payment.updateMany({
    where: { order_group_id: group.id, status: PAYMENT_STATUS.PENDING },
    data: { status: PAYMENT_STATUS.CANCELED },
  });
  // Bo cac truong client khac (orderNumber...), so tien tinh lai tu server.
  req.body = { order_group_id: rawId };
  return createMomoPayment(req, res);
});

// Backward-compatible alias for old frontend clients.
export const createBankTransferQR = createMomoPayment;

// MoMo ky moi callback IPN bang HMAC-SHA256 tren mot chuoi truong da sap xep.
// Neu khong kiem chung chu ky thi endpoint nay la cong mo: bat ky ai doan duoc
// requestId deu co the POST resultCode=0 de danh dau don da thanh toan ma khong
// tra dong nao. Thu tu cac truong duoi day la thu tu MoMo quy dinh cho IPN v2.
const verifyMomoIpnSignature = (data) => {
  const creds = momoCredentials();
  if (!creds) return false;
  const { secretKey, accessKey } = creds;
  const provided = String(data.signature || "");
  if (!provided) return false;

  const field = (value) => (value == null ? "" : String(value));
  const rawSignature =
    `accessKey=${accessKey}` +
    `&amount=${field(data.amount)}` +
    `&extraData=${field(data.extraData)}` +
    `&message=${field(data.message)}` +
    `&orderId=${field(data.orderId)}` +
    `&orderInfo=${field(data.orderInfo)}` +
    `&orderType=${field(data.orderType)}` +
    `&partnerCode=${field(data.partnerCode)}` +
    `&payType=${field(data.payType)}` +
    `&requestId=${field(data.requestId)}` +
    `&responseTime=${field(data.responseTime)}` +
    `&resultCode=${field(data.resultCode)}` +
    `&transId=${field(data.transId)}`;

  const expected = crypto
    .createHmac("sha256", secretKey)
    .update(rawSignature)
    .digest("hex");

  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(provided, "utf8");
  // So sanh chong tan cong do thoi gian.
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

export const momoIpnHandler = async (req, res) => {
  try {
    const data = { ...(req.body || {}), ...(req.query || {}) };
    const resultCode = data.resultCode ?? data.resultcode;
    const requestId = data.requestId ?? data.requestid;
    const transId = data.transId ?? data.transid;
    const momoOrderId = data.orderId ?? data.orderid;
    const message = data.message ?? data.errMsg ?? data.errorMessage ?? null;

    if (!verifyMomoIpnSignature(data)) {
      console.warn(
        "[momo-ipn] Callback refused: invalid signature",
        { requestId, momoOrderId }
      );
      return res
        .status(400)
        .json({ success: false, error: "Invalid signature" });
    }

    const isPaid = String(resultCode) === "0" || String(resultCode) === "00";

    if (!requestId && !momoOrderId) {
      return res.status(200).send("success");
    }

    const payment = await prisma.payment.findFirst({
      where: requestId
        ? { momo_request_id: String(requestId) }
        : { momo_order_id: String(momoOrderId) },
    });

    if (!payment) {
      return res.status(200).send("success");
    }

    // Chong sua so tien: callback phai khop dung so tien da gui cong. MoMo gui
    // VND; truoc day so voi payment.amount (USD) nen moi IPN that deu lech.
    const callbackAmount = Number(data.amount);
    if (isPaid && Number.isFinite(callbackAmount)) {
      const expectedAmount = expectedGatewayVnd(payment);
      if (Number.isFinite(expectedAmount) && callbackAmount !== expectedAmount) {
        console.warn("[momo-ipn] Callback refused: amount does not match", {
          expected: expectedAmount,
          received: callbackAmount,
        });
        return res
          .status(400)
          .json({ success: false, error: "Amount mismatch" });
      }
    }

    // Ghi mot lan (callback phat lai thi bo qua), dua don sang processing,
    // ghi no hoan tien neu don da bi huy truoc khi tien ve.
    await settleGatewayPayment(payment, {
      isPaid,
      fields: {
        momo_trans_id: transId ? String(transId) : null,
        result_code:
          resultCode != null && resultCode !== "" ? Number(resultCode) : null,
        message: message || payment.message,
        raw_response: data,
      },
    });

    return res.status(200).send("success");
  } catch (error) {
    console.error("MoMo IPN error:", error);
    // Still respond success to prevent repeated retries while we fix the root cause.
    return res.status(200).send("success");
  }
};

