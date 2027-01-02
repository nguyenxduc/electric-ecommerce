// payOS payouts: bank transfers from the marketplace's own payOS balance.
// https://payos.vn/docs/api/ - payOS has no sandbox, every accepted order moves real money.
import crypto from "node:crypto";

const TIMEOUT_MS = 30_000;
// Read on each call: tests and a changed app.env need no other wiring
const credentials = () => {
  const { PAYOS_PAYOUT_CLIENT_ID: id, PAYOS_PAYOUT_API_KEY: key, PAYOS_PAYOUT_CHECKSUM_KEY: checksum } = process.env;
  return id && key && checksum ? { id, key, checksum } : null;
};
export const payosReady = () => Boolean(credentials());

/** HMAC of the sorted, URL-encoded fields (not the signature of payOS payment links). */
export const payosSignature = (data, checksumKey) => {
  const raw = Object.keys(data)
    .sort()
    .map((k) => {
      const v = data[k] ?? "";
      return `${encodeURIComponent(k)}=${encodeURIComponent(typeof v === "object" ? JSON.stringify(v) : v)}`;
    })
    .join("&");
  return crypto.createHmac("sha256", checksumKey).update(raw).digest("hex");
};

const call = async (path, { body, headers } = {}) => {
  const { id, key, checksum } = credentials();
  const res = await fetch(`https://api-merchant.payos.vn/v1/payouts${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      "x-client-id": id,
      "x-api-key": key,
      ...(body && { "Content-Type": "application/json", "x-signature": payosSignature(body, checksum) }),
      ...headers,
    },
    ...(body && { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  return { status: res.status, json: await res.json() };
};

const FAILED = new Set(["FAILED", "CANCELLED", "REVERSED", "REJECTED"]);
/** One payOS order -> { state: "done" | "failed" | "processing", reference, message }. */
const read = (payout) => {
  const txn = payout.transactions?.[0];
  const state = txn?.state ?? payout.approvalState;
  if (txn?.state === "SUCCEEDED") return { state: "done", reference: String(txn.reference || payout.id) };
  if (FAILED.has(state)) {
    return { state: "failed", message: `payOS: ${txn?.errorMessage || `the transfer is ${state.toLowerCase()}`}` };
  }
  return { state: "processing", message: null };
};

/** Looks an order up by our id. "missing" = payOS has no such order, "silent" = no usable answer. */
export const findPayosTransfer = async (referenceId) => {
  try {
    const { json } = await call(`?referenceId=${encodeURIComponent(referenceId)}`);
    if (json.code !== "00" || !Array.isArray(json.data?.payouts)) {
      return { state: "silent", message: `payOS ${json.code}: ${json.desc}` };
    }
    const payout = json.data.payouts.find((p) => p.referenceId === referenceId);
    if (payout) return read(payout);
    // Other orders in the answer = payOS ignored the filter, so ours may be on another page
    return json.data.payouts.length
      ? { state: "silent", message: "payOS did not look for this transfer" }
      : { state: "missing", message: null };
  } catch (err) {
    return { state: "silent", message: `No clear answer from payOS: ${err.message}` };
  }
};

/**
 * Orders a transfer. Never throws. "no" = payOS answered no. Its codes are not documented, so a
 * "no" alone does not prove that nothing was ordered: the caller looks the order up later.
 */
export const createPayosTransfer = async ({ referenceId, amountVnd, description, bin, accountNo }) => {
  try {
    const { status, json } = await call("", {
      body: { referenceId, amount: amountVnd, description, toBin: bin, toAccountNumber: accountNo },
      headers: { "x-idempotency-key": referenceId },
    });
    if (json.code === "00" && json.data) return read(json.data);
    return { state: status >= 500 ? "silent" : "no", message: `payOS ${json.code}: ${json.desc}` };
  } catch (err) {
    return { state: "silent", message: `No clear answer from payOS: ${err.message}` };
  }
};
