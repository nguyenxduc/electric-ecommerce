import axiosClient from '../../lib/axios'
import type { BankAccount } from '../../client/components/common/BankAccountForm'

export type Payout = BankAccount & {
  id: number
  shop_id: number
  amount: number | string
  status: 'pending' | 'paid' | 'rejected'
  reference: string | null
  note: string | null
  completed_at: string | null
  created_at: string
}
type Pagination = { current_page: number; per_page: number; total_count: number; total_pages: number }

export type ShopPayouts = {
  balance: { available: number; on_hold: number; requested: number; paid: number }
  hold_days: number
  last_bank: BankAccount | null
  payouts: Payout[]
  pagination: Pagination
}
export type AdminPayout = Payout & { shop: { id: number; name: string; slug: string; status: string } }

export const fetchMyPayouts = async (params: { page: number; limit: number }): Promise<ShopPayouts> =>
  (await axiosClient.get('/payouts/mine', { params })).data.data

export const requestPayout = async (bank: BankAccount): Promise<Payout> =>
  (await axiosClient.post('/payouts/mine', bank)).data.data

// ---- Admin ----
export const fetchPayouts = async (params: {
  status: string
  page: number
  limit: number
}): Promise<{ payouts: AdminPayout[]; pagination: Pagination }> =>
  (await axiosClient.get('/payouts', { params })).data.data

export const completePayout = async (v: { id: number; reference: string }) =>
  (await axiosClient.patch(`/payouts/${v.id}/complete`, { reference: v.reference })).data

export const rejectPayout = async (v: { id: number; note: string }) =>
  (await axiosClient.patch(`/payouts/${v.id}/reject`, { note: v.note })).data
