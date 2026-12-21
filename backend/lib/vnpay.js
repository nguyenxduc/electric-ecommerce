// Cau hinh thu vien vnpay dung chung cho tao link (controller) va xac minh
// callback IPN/return (services/payment.service.js).
import { VNPay } from "vnpay";

export const VNPAY_REQUIRED_ENV = ["VNP_TMN_CODE", "VNP_HASH_SECRET"];

// VNPay chi nhan giao dich tu 5.000d tro len
export const VNPAY_MIN_AMOUNT_VND = Number(process.env.VNPAY_MIN_AMOUNT_VND || 5000);

export const hasVnpayConfig = () =>
  VNPAY_REQUIRED_ENV.every((key) => (process.env[key] || "").trim().length > 0);

export const vnpayInstance = () =>
  new VNPay({
    tmnCode: process.env.VNP_TMN_CODE || "",
    secureSecret: process.env.VNP_HASH_SECRET || "",
    vnpayHost: process.env.VNP_HOST || "https://sandbox.vnpayment.vn",
    testMode: process.env.VNP_TEST_MODE !== "false",
    hashAlgorithm: process.env.VNP_HASH_ALG || "SHA512",
  });
