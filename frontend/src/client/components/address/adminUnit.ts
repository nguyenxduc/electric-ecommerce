import type { AdminUnit } from '../../services/locationService'
import { accentedAdminName, adminNameKeys, foldAdminName, isUnaccented } from '../../utils/vnText'

// Tinh + phuong da chon. Ma null = chua chon (hoac dia chi cu chi co ten).
export type AdminValue = {
  province_code: string | null
  province: string
  ward_code: string | null
  ward: string
}

export const EMPTY_ADMIN: AdminValue = { province_code: null, province: '', ward_code: null, ward: '' }

// Dia chi cu (luu truoc khi co ma): so ten voi danh muc theo cung quy tac voi
// backend matchByName. Gom moi don vi trung khoa (bo dau/tien to); nhieu ung vien
// thi so them theo dau (chi khi ten cu co dau); van khong duy nhat -> null, de
// nguoi dung chon lai thay vi chon nham mot phuong khac co ma hop le.
export const matchAdminUnit = (units: AdminUnit[], name: string): AdminUnit | null => {
  const keys = new Set(adminNameKeys(name))
  if (!keys.size) return null
  const hits = units.filter(u => keys.has(foldAdminName(u.name)))
  if (hits.length <= 1) return hits[0] ?? null
  if (isUnaccented(name)) return null
  const want = accentedAdminName(name)
  const exact = hits.filter(u => accentedAdminName(u.name) === want)
  return exact.length === 1 ? exact[0] : null
}

// Kiem tra chung cho cac form: thieu tinh/phuong (chua chon tu danh sach)
export const adminUnitErrors = (
  v: AdminValue,
  messages: { province: string; ward: string }
): { province?: string; ward?: string } => {
  if (!v.province_code) return { province: messages.province }
  if (!v.ward_code) return { ward: messages.ward }
  return {}
}
