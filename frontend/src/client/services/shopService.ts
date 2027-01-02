import axiosClient from '../../lib/axios'
import { apiErrorResponse } from '../../lib/apiError'

export type Shop = {
  id: number
  name: string
  slug: string
  description: string | null
  logo_url: string | null
  banner_url: string | null
  status: 'pending' | 'active' | 'rejected' | 'suspended'
  rejection_reason?: string | null
  contact_email?: string | null
  contact_phone?: string | null
  address: string | null
  shipping_fee_override?: number | string | null
  free_shipping_threshold_override?: number | string | null
  pickup_province?: string | null
  pickup_district?: string | null
  pickup_ward?: string | null
  pickup_address?: string | null
  // Ma chuan danh muc 2 cap cua diem lay hang (null o shop cu chi co ten)
  pickup_province_code?: string | null
  pickup_ward_code?: string | null
  tax_code?: string | null
  tax_entity_type?: 'household' | 'company'
  created_at: string
  is_owner?: boolean
  follower_count?: number
  is_following?: boolean
  rating?: number | null
  review_count?: number
  _count?: { products: number }
}

export type ShopApplication = {
  name: string
  description?: string
  contact_email?: string
  contact_phone?: string
  address?: string
  shipping_fee_override?: number | string | null
  free_shipping_threshold_override?: number | string | null
  pickup_province?: string
  pickup_district?: string
  pickup_ward?: string
  pickup_address?: string
  pickup_province_code?: string | null
  pickup_ward_code?: string | null
  tax_code?: string
  tax_entity_type?: 'household' | 'company'
}

// Public shop profile (active shops; owners/admins can preview any status)
export const getShopBySlug = async (slug: string): Promise<Shop> => {
  const res = await axiosClient.get(`/shops/${encodeURIComponent(slug)}`)
  return res.data.data
}

// Public list of active shops
export const listShops = async (params?: { page?: number; limit?: number; search?: string }): Promise<Shop[]> => {
  const res = await axiosClient.get('/shops', { params })
  return res.data.data.shops
}

// Public product listing of a shop (same shape as the main product listing)
export const getShopProducts = async (
  slug: string,
  params?: { page?: number; limit?: number; sort?: string; search?: string }
) => {
  const res = await axiosClient.get(
    `/shops/${encodeURIComponent(slug)}/products`,
    { params }
  )
  return res.data
}

// The caller's own shop (any status); 404 when none exists
export const getMyShop = async (): Promise<Shop | null> => {
  try {
    const res = await axiosClient.get('/shops/me')
    return res.data.data
  } catch (err: unknown) {
    if (apiErrorResponse(err).status === 404) return null
    throw err
  }
}

export const applyForShop = async (payload: ShopApplication): Promise<Shop> => {
  const res = await axiosClient.post('/shops/apply', payload)
  return res.data.data
}

// Owner edits shop profile; resubmits automatically when status is rejected
export const updateMyShop = async (
  payload: Partial<ShopApplication>
): Promise<Shop> => {
  const res = await axiosClient.patch('/shops/me', payload)
  return res.data.data
}

export type ShopVoucher = {
  id: number
  code: string
  description: string | null
  discount_type: 'percent' | 'fixed'
  discount_value: number | string
  min_order: number | string | null
  max_discount?: number | string | null
  starts_at?: string | null
  expires_at: string | null
  // nguoi dang xem da luu vao kho (khach: false)
  claimed?: boolean
}

// Collectible vouchers displayed on the shop's public page
export const getShopVouchers = async (slug: string): Promise<ShopVoucher[]> => {
  const res = await axiosClient.get(
    `/coupons/shop/${encodeURIComponent(slug)}`
  )
  return res.data.data?.coupons || []
}

export type FollowedShop = {
  id: number
  name: string
  slug: string
  logo_url: string | null
  product_count: number
  follower_count: number
  followed_at: string
}

export const followShop = async (slug: string) => {
  await axiosClient.post(`/shops/${encodeURIComponent(slug)}/follow`)
}

export const unfollowShop = async (slug: string) => {
  await axiosClient.delete(`/shops/${encodeURIComponent(slug)}/follow`)
}

export const getFollowedShops = async (params?: { page?: number; limit?: number }): Promise<FollowedShop[]> => {
  const res = await axiosClient.get('/shops/following/mine', { params })
  return res.data.data.shops
}

// ---- Xac minh danh tinh chu shop (KYC) ----
export type KycMode = 'mock' | 'shufti' | 'documents' | 'off'
export type KycStatus = 'pending' | 'accepted' | 'declined' | 'review' | 'expired'
export type ShopVerification = {
  reference: string
  status: KycStatus
  decision_reason: string | null
  verification_url: string | null
  created_at: string
  completed_at: string | null
}
export type MyShopVerification = {
  mode: KycMode
  shop_status: Shop['status']
  verification: ShopVerification | null
}

export const getMyShopVerification = async (): Promise<MyShopVerification> => {
  const res = await axiosClient.get('/shops/me/verification')
  return res.data?.data
}

export const startShopVerification = async (): Promise<{ mode: KycMode; verification: ShopVerification }> => {
  const res = await axiosClient.post('/shops/me/verification')
  return res.data?.data
}

export type IdentityPhotos = { front: File; back?: File | null; selfie: File }
/** An admin compares the photos, so the result does not come right away. */
export const sendIdentityPhotos = async (photos: IdentityPhotos) => {
  const form = new FormData()
  for (const [k, file] of Object.entries(photos)) if (file) form.append(k, file)
  await axiosClient.post('/shops/me/verification/documents', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 120_000
  })
}

export const completeMockVerification = async (payload: {
  reference: string
  outcome: 'accepted' | 'declined' | 'review'
  reason?: string
}) => {
  const res = await axiosClient.post('/kyc/mock/complete', payload)
  return res.data?.data as { applied: boolean; status: KycStatus }
}
