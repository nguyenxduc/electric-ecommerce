import { BANKS } from "../constants/banks.js";
import { AppError } from "../middleware/error.middleware.js";

const text = (v, max) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Reads the bank account a person wants money on. Throws 400 when a part is missing or malformed. */
export const parseBankAccount = (body) => {
  const bank = BANKS.find((b) => b.bin === body?.bank_bin);
  const bank_account_name = text(body?.bank_account_name, 100);
  const bank_account_no = text(body?.bank_account_no, 40).replace(/[\s.-]/g, "");
  if (!bank) throw new AppError("Choose a bank from the list", 400);
  // 19 = the longest account number a VietQR code can carry
  if (!/^\d{6,19}$/.test(bank_account_no)) {
    throw new AppError("bank_account_no must be 6 to 19 digits", 400);
  }
  if (bank_account_name.length < 2) throw new AppError("bank_account_name is required", 400);
  return { bank_bin: bank.bin, bank_name: bank.name, bank_account_no, bank_account_name };
};
