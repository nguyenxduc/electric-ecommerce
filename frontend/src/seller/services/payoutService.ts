import axiosClient from '../../lib/axios'
import type { BankAccount, BankAccountInput } from '../../client/components/common/BankAccountForm'
import type { BankTransfer, TransferOutcome } from '../../admin/services/returnRefundService'

export type Payout = BankAccount & {
  id: number
  shop_id: number
  amount: number | string
  // processing = ordered at payOS, not arrived yet
  status: 'pending' | 'processing' | 'paid' | 'rejected'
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
export type AdminPayout = Payout & {
  gateway_request_id: string | null
  gateway_error: string | null
  transfer: BankTransfer | null
  shop: { id: number; name: string; slug: string; status: string }
}

export const fetchMyPayouts = async (params: { page: number; limit: number }): Promise<ShopPayouts> =>
  (await axiosClient.get('/payouts/mine', { params })).data.data

export const requestPayout = async (bank: BankAccountInput): Promise<Payout> =>
  (await axiosClient.post('/payouts/mine', bank)).data.data

// ---- Admin ----
export const fetchPayouts = async (params: {
  status: string
  page: number
  limit: number
}): Promise<{ payouts: AdminPayout[]; can_transfer: boolean; pagination: Pagination }> =>
  (await axiosClient.get('/payouts', { params })).data.data

export const completePayout = async (v: { id: number; reference: string }) =>
  (await axiosClient.patch(`/payouts/${v.id}/complete`, { reference: v.reference })).data

/** payOS sends the money. It arrives a little later, the row then closes by itself. */
export const transferPayout = async (id: number): Promise<{ outcome: TransferOutcome }> =>
  (await axiosClient.post(`/payouts/${id}/transfer`, undefined, { timeout: 70_000 })).data.data

export const rejectPayout = async (v: { id: number; note: string }) =>
  (await axiosClient.patch(`/payouts/${v.id}/reject`, { note: v.note })).data
