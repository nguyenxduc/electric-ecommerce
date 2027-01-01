import { prisma } from "../lib/db.js";
import { momoCredentials } from "../lib/momo.js";
import { hasVnpayConfig } from "../lib/vnpay.js";

/** What a buyer can choose now: the gateway has its keys and no admin switched it off. */
export const availablePaymentMethods = async () => {
  const off = await prisma.setting.findMany({
    where: {
      key: { in: ["enable_momo", "enable_vnpay"] },
      value: "false",
      deleted_at: null,
    },
    select: { key: true },
  });
  const isOn = (method) => !off.some((s) => s.key === `enable_${method}`);
  return [
    "cod",
    ...(momoCredentials() && isOn("momo") ? ["momo"] : []),
    ...(hasVnpayConfig() && isOn("vnpay") ? ["vnpay"] : []),
  ];
};
