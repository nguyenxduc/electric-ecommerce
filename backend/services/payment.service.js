// Ghi ket qua thanh toan tu cong (MoMo, VNPay) sau khi controller/handler da xac
// minh chu ky. Dung chung de hai cong theo cung quy tac: chi ghi mot lan, khong
// hoi sinh don da huy, ghi no hoan tien khi tien ve sau khi don bi huy.
import { prisma } from "../lib/db.js";
import { ORDER_STATUS, PAYMENT_STATUS } from "../constants/status.js";
import { usdToGatewayVnd } from "../lib/gatewayAmount.js";
import { vnpayInstance } from "../lib/vnpay.js";
import { writeAuditLog } from "./audit.service.js";
import { oweRefund } from "./refund.service.js";
import { withTxConflictRetry } from "../lib/transaction.js";

// So tien VND cong phai bao ve. Ban ghi cu (truoc khi co amount_vnd) quy doi lai
// tu USD theo ti gia hien tai.
export const expectedGatewayVnd = (payment) =>
  payment.amount_vnd ?? usdToGatewayVnd(payment.amount);

/**
 * Ghi ket qua cho mot payment. `fields` la cac cot rieng cua tung cong
 * (momo_trans_id, result_code, message, raw_response...).
 * Tra ve { applied }: false khi payment da paid tu truoc (callback phat lai)
 * hoac mot callback khac vua ghi xong.
 */
export const settleGatewayPayment = async (payment, { isPaid, fields = {} }) => {
  // Tien thu thua so voi cac don con song cua checkout (USD). Lon hon 0 khi
  // tien ve sau khi mot phan hay toan bo don da bi huy (vd. het han giu cho,
  // hoac job huy tung don con mot va IPN chen vao giua).
  let refundOwedAmount = 0;

  const applied = await withTxConflictRetry(() => prisma.$transaction(async (tx) => {
    refundOwedAmount = 0;
    // Same lock as onSuborderCancelled: a cancellation running at the same time either
    // sees this payment or is seen here, so the money is always owed by one of the two.
    await tx.$queryRaw`SELECT id FROM order_groups WHERE id = ${payment.order_group_id} FOR NO KEY UPDATE`;
    // Cong thanh toan phat lai callback la chuyen binh thuong: gateway tu retry
    // khi khong nhan duoc 200, ke tan cong cung co the phat lai nguyen mot payload
    // hop le. Cap nhat co dieu kien de chi ban ghi chua paid moi duoc ghi, khong
    // ghi de paid_at, ma giao dich, raw_response.
    const res = await tx.payment.updateMany({
      where: { id: payment.id, status: { not: PAYMENT_STATUS.PAID } },
      data: {
        ...fields,
        status: isPaid ? PAYMENT_STATUS.PAID : PAYMENT_STATUS.FAILED,
        paid_at: isPaid ? payment.paid_at ?? new Date() : null,
      },
    });
    if (res.count === 0) return false;

    // Da tra: dua cac don con cua checkout sang processing (khong dung toi don
    // da huy/da giao). Khong hoi sinh don da huy (kho da tra); tien da thu thi
    // ghi no hoan tien.
    if (isPaid) {
      const live = await tx.order.aggregate({
        where: {
          order_group_id: payment.order_group_id,
          status: { not: ORDER_STATUS.CANCELLED },
          deleted_at: null,
        },
        _sum: { total_amount: true },
      });
      // A second link paid for the same checkout: the first payment already covers it
      const others = await tx.payment.aggregate({
        where: {
          order_group_id: payment.order_group_id,
          status: PAYMENT_STATUS.PAID,
          id: { not: payment.id },
        },
        _sum: { amount: true },
      });
      const uncovered = Math.max(
        0,
        Number(live._sum.total_amount || 0) - Number(others._sum.amount || 0)
      );
      refundOwedAmount = Math.round((Number(payment.amount) - uncovered) * 100) / 100;
      await tx.order.updateMany({
        where: {
          order_group_id: payment.order_group_id,
          status: ORDER_STATUS.PENDING,
          deleted_at: null,
        },
        data: { status: ORDER_STATUS.PROCESSING },
      });
      if (refundOwedAmount > 0) {
        const group = await tx.orderGroup.findUniqueOrThrow({
          where: { id: payment.order_group_id },
          select: { user_id: true },
        });
        await oweRefund(tx, {
          orderGroupId: payment.order_group_id,
          paymentId: payment.id,
          userId: group.user_id,
          amount: refundOwedAmount,
          reason: "late_payment",
        });
      }
    }
    return true;
  }));

  if (applied && refundOwedAmount > 0) {
    const group = await prisma.orderGroup.findUnique({
      where: { id: payment.order_group_id },
      select: { user_id: true },
    });
    writeAuditLog({
      userId: group?.user_id,
      action: "REFUND_OWED",
      resource: "order_group",
      resourceId: payment.order_group_id,
      metadata: {
        order_group_id: payment.order_group_id.toString(),
        payment_id: payment.id.toString(),
        amount: refundOwedAmount.toFixed(2),
        paid_amount: payment.amount?.toString?.() ?? payment.amount,
        reason: "payment received after orders cancelled",
      },
    });
  }

  return { applied };
};

// Ket qua xu ly callback VNPay (IPN hoac trang return), controller doi ra ma tra loi
export const VNPAY_RESULT = Object.freeze({
  BAD_SIGNATURE: "BAD_SIGNATURE",
  NOT_FOUND: "NOT_FOUND",
  BAD_AMOUNT: "BAD_AMOUNT",
  ALREADY_CONFIRMED: "ALREADY_CONFIRMED",
  CONFIRMED: "CONFIRMED",
});

/**
 * Xac minh va ghi mot callback VNPay. IPN va trang return deu goi ham nay:
 * chu ky HMAC bang secret cua shop nen callback ky dung la tu VNPay du den tu
 * dau, va may dev khong co URL public cho IPN van xac nhan duoc qua return.
 * Thu tu kiem theo tai lieu VNPay: chu ky -> ma giao dich -> so tien -> trang thai.
 */
export const confirmVnpayCallback = async (query) => {
  let verify;
  try {
    verify = vnpayInstance().verifyIpnCall(query || {});
  } catch {
    return { result: VNPAY_RESULT.BAD_SIGNATURE };
  }
  if (!verify?.isVerified) return { result: VNPAY_RESULT.BAD_SIGNATURE };

  const txnRef = String(verify.vnp_TxnRef || "");
  const payment = txnRef
    ? await prisma.payment.findFirst({ where: { txn_ref: txnRef, provider: "vnpay" } })
    : null;
  if (!payment) return { result: VNPAY_RESULT.NOT_FOUND };

  // Thu vien da chia vnp_Amount cho 100, ve dung don vi VND
  if (Number(verify.vnp_Amount) !== expectedGatewayVnd(payment)) {
    return { result: VNPAY_RESULT.BAD_AMOUNT, payment };
  }

  if (payment.status === PAYMENT_STATUS.PAID || payment.status === PAYMENT_STATUS.FAILED) {
    return { result: VNPAY_RESULT.ALREADY_CONFIRMED, payment };
  }

  // Thanh cong khi ca ma phan hoi va trang thai giao dich deu la 00
  const isPaid =
    String(query.vnp_ResponseCode) === "00" &&
    (query.vnp_TransactionStatus == null || String(query.vnp_TransactionStatus) === "00");
  const responseCode = Number.parseInt(query.vnp_ResponseCode, 10);

  const { applied } = await settleGatewayPayment(payment, {
    isPaid,
    fields: {
      result_code: Number.isFinite(responseCode) ? responseCode : null,
      message: query.vnp_TransactionNo ? `vnp_TransactionNo=${query.vnp_TransactionNo}` : payment.message,
      raw_response: { ...query },
    },
  });
  const fresh = await prisma.payment.findUnique({ where: { id: payment.id } });
  return {
    result: applied ? VNPAY_RESULT.CONFIRMED : VNPAY_RESULT.ALREADY_CONFIRMED,
    payment: fresh,
  };
};
