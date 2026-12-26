// Adapter Shufti Pro (eKYC). Tai khoan trial/sandbox dung chung URL voi ban that.
// Tai lieu: https://developers.shuftipro.com/docs/verification_endpoints/requests
import crypto from "node:crypto";

const API = "https://api.shuftipro.com";
const TIMEOUT_MS = 10000;

export const SHUFTI_REQUIRED_ENV = ["SHUFTI_CLIENT_ID", "SHUFTI_SECRET_KEY"];

const authHeader = () =>
  "Basic " +
  Buffer.from(`${process.env.SHUFTI_CLIENT_ID}:${process.env.SHUFTI_SECRET_KEY}`).toString("base64");

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

/**
 * Chu ky header `Signature` = sha256(body tho + sha256(secret)) voi tai khoan
 * dang ky sau 15/03/2023; tai khoan cu dung sha256(body + secret). Ca hai deu
 * can secret nen chap nhan ca hai. So sanh hang so thoi gian.
 */
export const verifySignature = (rawBody, signature, secret = process.env.SHUFTI_SECRET_KEY) => {
  if (!rawBody || !signature || !secret) return false;
  const body = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody);
  const got = Buffer.from(String(signature).trim().toLowerCase());
  return [sha256(body + sha256(secret)), sha256(body + secret)].some((want) => {
    const w = Buffer.from(want);
    return w.length === got.length && crypto.timingSafeEqual(w, got);
  });
};

// Loi mang / HTTP / phan hoi la -> nem Error co `kycUnavailable` de service tra 503
const unavailable = (msg) => Object.assign(new Error(`shufti: ${msg}`), { kycUnavailable: true });

const post = async (path, body) => {
  let res;
  try {
    res = await fetch(`${API}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: authHeader() },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw unavailable(`khong ket noi duoc (${err.message})`);
  }
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // khong phai JSON -> bao loi duoi
  }
  if (!json) throw unavailable(`${res.status} ${text.slice(0, 120)}`);
  if (path === "/status" && !verifySignature(text, res.headers.get("signature"))) {
    throw unavailable("sai chu ky phan hoi /status");
  }
  return { status: res.status, json };
};

/** Tao yeu cau xac minh onsite: giay to (OCR) + khuon mat, tra trang chup cua Shufti. */
// redirect_url chi gui khi dat SHUFTI_REDIRECT_URL: domain phai khai bao trong Backoffice,
// neu khong Shufti tra request.invalid. Mac dinh frontend mo Shufti o tab moi va tu hoi ket qua.
export const createVerification = async ({ reference, owner }) => {
  const body = {
    reference,
    email: owner?.email || undefined,
    language: "EN",
    verification_mode: "any",
    ttl: 30,
    ...(process.env.SHUFTI_REDIRECT_URL && { redirect_url: process.env.SHUFTI_REDIRECT_URL }),
    ...(process.env.SHUFTI_CALLBACK_URL && { callback_url: process.env.SHUFTI_CALLBACK_URL }),
    ...(process.env.SHUFTI_COUNTRY && { country: process.env.SHUFTI_COUNTRY }),
    // Tai khoan trial: Shufti khong xu ly anh, tra ket qua cai san (khong buoc nao bi tu choi = Dat).
    // SHUFTI_SANDBOX=1 la du; journey (Backoffice -> Sandbox) chi can khi muon demo Khong dat.
    ...(process.env.SHUFTI_SANDBOX === "1" && { sandbox: true }),
    ...(process.env.SHUFTI_SANDBOX_JOURNEY_ID && { sandbox_journey_id: process.env.SHUFTI_SANDBOX_JOURNEY_ID }),
    document: {
      supported_types: ["id_card", "passport", "driving_license"],
      name: "",
      dob: "",
      document_number: "",
      expiry_date: "",
      issue_date: "",
    },
    face: { proof: "" },
  };
  const { status, json } = await post("/", body);
  if (json.event !== "request.pending" || !json.verification_url) {
    throw unavailable(`${status} ${json.event || ""} ${json.error?.message || ""}`.trim());
  }
  return { verification_url: json.verification_url };
};

/** Hoi trang thai khi mat callback (localhost khong co URL public). */
export const fetchStatus = async (reference) => (await post("/status", { reference })).json;

/**
 * Doi su kien Shufti -> ket qua noi bo.
 * accepted | declined | review | cancelled (cho thu lai) | null (bo qua)
 */
export const mapEvent = (payload) => {
  const event = payload?.event;
  switch (event) {
    case "verification.accepted":
      return { outcome: "accepted", reason: null };
    case "verification.declined":
      return { outcome: "declined", reason: payload.declined_reason || null };
    case "verification.cancelled":
    case "request.timeout":
      return { outcome: "cancelled", reason: event };
    case "review.pending":
    case "request.invalid":
    case "request.unauthorized":
    case "request.deleted":
      return { outcome: "review", reason: `Shufti: ${event}` };
    default:
      return { outcome: null, reason: null }; // request.pending, request.received, ...
  }
};

// Chi giu phan can cho audit; bo proofs (link anh) va verification_data (du lieu ca nhan)
export const summarize = (p) => ({
  event: p?.event ?? null,
  reference: p?.reference ?? null,
  verification_result: p?.verification_result ?? null,
  declined_reason: p?.declined_reason ?? null,
  declined_codes: p?.declined_codes ?? null,
  country: p?.country ?? null,
});
