// Sends refunds and seller payouts to a bank account through payOS.
//
// The row is claimed ("processing") before the call and stays closed to everyone until payOS says how
// the transfer ended. payOS answers before the money has arrived, so a job asks for the result. A row
// goes back only when payOS reports a failure, or still has no such order after a while.
import { prisma } from "../lib/db.js";
import { AppError } from "../middleware/error.middleware.js";
import { REFUND_STATUS } from "../constants/status.js";
import { notifyAdmins } from "../lib/notify.js";
import { createPayosTransfer, findPayosTransfer, payosReady } from "../lib/payos.js";
import { transferDetails } from "../lib/vietqr.js";
import { BANK_TRANSFER_PREFIX, closeRefund } from "./refund.service.js";
import { closePayout } from "./payout.service.js";

// Refunds and payouts share these two values
const { PENDING, PROCESSING } = REFUND_STATUS;
// An order payOS still does not know after this long does not exist: it answered no / it was silent
const REFUSED_AFTER_MS = 2 * 60_000;
const LOST_AFTER_MS = 10 * 60_000;

const LEDGERS = {
  refund: { rows: prisma.refund, label: "REFUND", prefix: `${BANK_TRANSFER_PREFIX}R`, close: closeRefund },
  payout: { rows: prisma.payout, label: "PAYOUT", prefix: `${BANK_TRANSFER_PREFIX}P`, close: closePayout },
};

/** Writes what payOS said. Returns "done" | "refused" | "unknown" (on its way, or not clear yet). */
const settle = async (ledger, row, { state, reference, message }) => {
  const mine = { status: PROCESSING, gateway_request_id: row.gateway_request_id };
  // gateway_error on a processing row = payOS answered no; the job checks that it means it
  if (state === "no") await ledger.rows.updateMany({ where: { id: row.id, ...mine }, data: { gateway_error: message } });
  if (state === "done") {
    await ledger.close(row.id, mine, { reference });
    return "done";
  }
  if (state === "failed") {
    // A new id next time: payOS keeps refusing the old one
    await ledger.rows.updateMany({
      where: { id: row.id, ...mine },
      data: { status: PENDING, gateway_request_id: null, gateway_error: message },
    });
    return "refused";
  }
  return "unknown";
};

/** kind: "refund" | "payout". Returns { outcome, message, row }. */
export const sendBankTransfer = async ({ kind, id, adminId }) => {
  const ledger = LEDGERS[kind];
  if (!payosReady()) throw new AppError("payOS is not configured", 409);
  const before = await ledger.rows.findUnique({ where: { id: BigInt(id) } });
  if (!before) throw new AppError(`This ${kind} does not exist`, 404);
  const transfer = transferDetails(before, ledger.label);
  if (!transfer) throw new AppError(`This ${kind} has no bank account from the bank list`, 409);

  // An order that got lost keeps its id: if it did arrive, payOS will not accept it a second time
  const isRetry = Boolean(before.gateway_request_id?.startsWith(ledger.prefix));
  const requestId = isRetry ? before.gateway_request_id : `${ledger.prefix}${before.id}T${Date.now()}`;
  const claimed = await ledger.rows.updateMany({
    // updated_at: the bank account read above is still the one on the row
    where: { id: before.id, status: PENDING, updated_at: before.updated_at },
    data: { status: PROCESSING, gateway_request_id: requestId, gateway_error: null, completed_by: BigInt(adminId) },
  });
  if (claimed.count === 0) {
    throw new AppError(`This ${kind} was changed, is already being sent or is closed. Reload the page.`, 409);
  }

  const row = { ...before, gateway_request_id: requestId };
  const earlier = isRetry ? await findPayosTransfer(requestId) : { state: "missing" };
  const answer =
    earlier.state !== "missing"
      ? earlier
      : await createPayosTransfer({
          referenceId: requestId,
          amountVnd: transfer.amount_vnd,
          description: transfer.content,
          bin: row.bank_bin,
          accountNo: row.bank_account_no,
        });
  const outcome = await settle(ledger, row, answer);
  return {
    outcome,
    message: answer.message ?? null,
    row: await ledger.rows.findUnique({ where: { id: row.id } }),
  };
};

/** Asks payOS about every transfer on its way. Returns how many were closed or failed. */
export const syncBankTransfers = async () => {
  const counts = { done: 0, refused: 0, unknown: 0 };
  if (!payosReady()) return counts;
  for (const [kind, ledger] of Object.entries(LEDGERS)) {
    const rows = await ledger.rows.findMany({
      where: { status: PROCESSING, gateway_request_id: { startsWith: ledger.prefix } },
      orderBy: { id: "asc" },
      take: 100,
    });
    for (const row of rows) {
      const answer = await findPayosTransfer(row.gateway_request_id);
      if (answer.state === "missing") {
        const age = Date.now() - row.updated_at;
        if (row.gateway_error && age > REFUSED_AFTER_MS) {
          Object.assign(answer, { state: "failed", message: row.gateway_error });
        } else if (!row.gateway_error && age > LOST_AFTER_MS) {
          await ledger.rows.updateMany({
            where: { id: row.id, status: PROCESSING, gateway_request_id: row.gateway_request_id },
            data: { status: PENDING, gateway_error: "payOS never received this transfer. Send it again with payOS." },
          });
          counts.refused++;
          continue;
        }
      }
      const outcome = await settle(ledger, row, answer);
      counts[outcome]++;
      if (outcome === "refused") {
        await notifyAdmins({
          title: "Bank transfer failed",
          message: `Transfer for ${kind} ${row.id} did not go through. ${answer.message}`,
          type: "SYSTEM",
        });
      }
    }
  }
  return counts;
};
