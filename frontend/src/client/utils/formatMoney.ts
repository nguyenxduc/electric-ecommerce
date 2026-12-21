import { USD_TO_VND_RATE } from './gatewayAmount'

/** DB, checkout va loyalty luu gia USD; giao dien hien thi VND nhu cac san VN. */
export const STORE_CURRENCY = 'USD'

/** Doi so tien USD (dang luu) sang VND de hien thi, vd 199 -> "₫4.975.000". */
export const formatPrice = (value: number | string | null | undefined) => {
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  return `₫${Math.round(n * USD_TO_VND_RATE).toLocaleString('vi-VN')}`
}

// Form seller/admin nhap VND; DB luu USD Decimal(10,2) nen gia lam tron toi boi so
// cua 250₫ (ty gia 25000). Gia chan nghin giu nguyen khi tai lai.
export const usdToVnd = (usd: number | string | null | undefined) =>
  Math.round(Number(usd || 0) * USD_TO_VND_RATE)
export const vndToUsd = (vnd: number | string | null | undefined) =>
  Math.round((Number(vnd || 0) / USD_TO_VND_RATE) * 100) / 100
