import { prisma } from "./db.js";

// Reads a numeric platform setting by key, falling back to defaultValue
// when the row is missing or not a number.
export const getSettingNumber = async (key, defaultValue) => {
  try {
    const setting = await prisma.setting.findFirst({
      where: { key, deleted_at: null },
    });
    if (!setting) return defaultValue;
    const n = Number(setting.value);
    return Number.isFinite(n) ? n : defaultValue;
  } catch (error) {
    console.error(`getSettingNumber(${key}) error:`, error);
    return defaultValue;
  }
};

export const COMMISSION_RATE_KEY = "platform_commission_rate";
const MAX_COMMISSION_RATE = 0.5;

/** Why a value cannot be saved for this key, or null. Only keys that move money are checked. */
export const settingValueError = (key, value) => {
  if (key !== COMMISSION_RATE_KEY) return null;
  // Number("") is 0, which would switch the fee off by accident
  const text = String(value).trim();
  const rate = text === "" ? NaN : Number(text);
  return rate >= 0 && rate <= MAX_COMMISSION_RATE
    ? null
    : `The platform fee must be between 0% and ${MAX_COMMISSION_RATE * 100}%`;
};
