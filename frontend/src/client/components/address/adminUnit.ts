import type { AdminUnit } from '../../services/locationService'
import { foldAdminName, foldVietnamese } from '../../utils/vnText'

// Tinh + phuong da chon. Ma null = chua chon (hoac dia chi cu chi co ten).
export type AdminValue = {
  province_code: string | null
  province: string
  ward_code: string | null
  ward: string
}

export const EMPTY_ADMIN: AdminValue = { province_code: null, province: '', ward_code: null, ward: '' }

// Dia chi cu (luu truoc khi co ma): so ten voi danh muc - khop nguyen van (bo dau)
// truoc, roi khop sau khi bo tien to "Thanh pho/Tinh/Phuong/Xa..."
export const matchAdminUnit = (units: AdminUnit[], name: string): AdminUnit | null => {
  const key = foldAdminName(name)
  if (!key) return null
  const full = foldVietnamese(name)
  return (
    units.find(u => foldVietnamese(u.name) === full) ?? units.find(u => foldAdminName(u.name) === key) ?? null
  )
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
