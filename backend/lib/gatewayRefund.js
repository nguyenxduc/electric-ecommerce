// Sends money back through the gateway that took it. Money must never go out twice, so an answer
// is "refused" only when the gateway clearly said no or was never reached; anything else (timeout, unknown code, bad
// signature) is "unknown" and a person checks the gateway portal before trying again.
import crypto from "node:crypto";
import { momoCredentials } from "./momo.js";
import { hasVnpayConfig } from "./vnpay.js";

const TIMEOUT_MS = 35_000; // MoMo asks for at least 30 s
const hmac = (algorithm, secret, raw) => crypto.createHmac(algorithm, secret).update(raw).digest("hex");
const same = (a, b) => {
  const [x, y] = [Buffer.from(String(a ?? "").toLowerCase()), Buffer.from(String(b ?? "").toLowerCase())];
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const post = async (url, body) => {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  return res.json();
};
// The request never left this server, so nothing can have been refunded
const NOT_SENT = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "EHOSTUNREACH", "ENETUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);
const answer = (outcome, { reference = null, message = null } = {}) => ({ outcome, reference, message });

// Bad request, bad signature, wrong amount or transaction, not enough balance, not refundable.
// Not 1081: it can mean the payment was already refunded.
const MOMO_REFUSED = new Set([11, 12, 13, 20, 21, 22, 42, 43, 1001, 1088, 11007]);
const momo = {
  problem: (p) =>
    !momoCredentials() ? "MoMo is not configured" : !/^\d+$/.test(p.momo_trans_id ?? "") ? "This payment has no MoMo transaction id" : null,
  send: async ({ payment, amountVnd, requestId, description }) => {
    const { partnerCode, accessKey, secretKey } = momoCredentials();
    const create = process.env.MOMO_ENDPOINT || "https://test-payment.momo.vn/v2/gateway/api/create";
    const body = {
      partnerCode,
      orderId: requestId,
      requestId,
      amount: amountVnd,
      transId: Number(payment.momo_trans_id),
      lang: "en",
      description,
    };
    const raw =
      `accessKey=${accessKey}&amount=${body.amount}&description=${description}&orderId=${requestId}` +
      `&partnerCode=${partnerCode}&requestId=${requestId}&transId=${body.transId}`;
    const data = await post(create.replace(/\/create$/, "/refund"), {
      ...body,
      signature: hmac("sha256", secretKey, raw),
    });
    const message = `MoMo ${data.resultCode}: ${data.message}`;
    if (data.resultCode === 0 && data.transId) return answer("done", { reference: String(data.transId) });
    return answer(MOMO_REFUSED.has(data.resultCode) ? "refused" : "unknown", { message });
  },
};

// Wrong merchant, format, transaction not found or not paid, wrong signature
const VNPAY_REFUSED = new Set(["02", "03", "91", "95", "97"]);
const vnNow = () => new Date(Date.now() + 7 * 3_600_000).toISOString().replace(/\D/g, "").slice(0, 14);
// VNPay finds the payment by the create date we put in its link
const vnpayDate = (p) => {
  try {
    return new URL(p.pay_url).searchParams.get("vnp_CreateDate");
  } catch {
    return null;
  }
};
const vnpay = {
  problem: (p) =>
    !hasVnpayConfig() ? "VNPay is not configured" : !p.txn_ref || !vnpayDate(p) ? "This payment has no VNPay transaction" : null,
  // Not vnpay.refund() of the library: it divides the amount by 100 before it checks the
  // signature of the answer, so a successful refund always looks forged.
  send: async ({ payment, amountVnd, requestId, description, isFull, adminId }) => {
    const sign = (parts) =>
      hmac((process.env.VNP_HASH_ALG || "SHA512").toLowerCase(), process.env.VNP_HASH_SECRET, parts.map((v) => v ?? "").join("|"));
    const body = {
      vnp_RequestId: requestId,
      vnp_Version: "2.1.0",
      vnp_Command: "refund",
      vnp_TmnCode: process.env.VNP_TMN_CODE,
      vnp_TransactionType: isFull ? "02" : "03",
      vnp_TxnRef: payment.txn_ref,
      vnp_Amount: amountVnd * 100,
      vnp_TransactionNo: String(payment.raw_response?.vnp_TransactionNo ?? "0"),
      vnp_TransactionDate: vnpayDate(payment),
      vnp_CreateBy: `admin${adminId}`,
      vnp_CreateDate: vnNow(),
      vnp_IpAddr: "127.0.0.1",
      vnp_OrderInfo: description,
    };
    const host = process.env.VNP_HOST || "https://sandbox.vnpayment.vn";
    // The body lists the fields in the order VNPay signs them
    const data = await post(new URL("/merchant_webapi/api/transaction", host), {
      ...body,
      vnp_SecureHash: sign(Object.values(body)),
    });
    const code = String(data.vnp_ResponseCode);
    const message = `VNPay ${code}: ${data.vnp_Message}`;
    if (VNPAY_REFUSED.has(code)) return answer("refused", { message });
    const expected = sign([
      data.vnp_ResponseId, data.vnp_Command, data.vnp_ResponseCode, data.vnp_Message, data.vnp_TmnCode,
      data.vnp_TxnRef, data.vnp_Amount, data.vnp_BankCode, data.vnp_PayDate, data.vnp_TransactionNo,
      data.vnp_TransactionType, data.vnp_TransactionStatus, data.vnp_OrderInfo,
    ]);
    if (code !== "00") return answer("unknown", { message });
    if (!same(expected, data.vnp_SecureHash)) return answer("unknown", { message: "VNPay answered with a wrong signature" });
    // 00 only says the request arrived; 09 = the refund itself was rejected
    if (String(data.vnp_TransactionStatus) === "09") {
      return answer("refused", { message: "VNPay rejected the refund (transaction status 09)" });
    }
    return answer("done", { reference: String(data.vnp_TransactionNo || requestId) });
  },
};

const GATEWAYS = { momo, vnpay };

/** Why a payment cannot be refunded through its gateway, or null when it can. */
export const gatewayRefundProblem = (payment) =>
  !payment || !GATEWAYS[payment.provider]
    ? "This order was not paid online. Send a bank transfer instead."
    : GATEWAYS[payment.provider].problem(payment);

/** Never throws: { outcome: "done" | "refused" | "unknown", reference, message }. */
export const sendGatewayRefund = async (request) => {
  try {
    return await GATEWAYS[request.payment.provider].send(request);
  } catch (err) {
    console.error(`[refund] ${request.payment.provider} ${request.requestId}:`, err.message);
    if (NOT_SENT.has(err.cause?.code)) {
      return answer("refused", { message: `Cannot reach the gateway (${err.cause.code}). Nothing was sent.` });
    }
    return answer("unknown", { message: `No clear answer from the gateway: ${err.message}` });
  }
};
