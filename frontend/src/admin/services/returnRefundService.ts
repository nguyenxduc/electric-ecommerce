import axiosClient from '../../lib/axios'

type Pagination = { current_page: number; per_page: number; total_count: number; total_pages: number }
type Person = { id: number; name: string | null; email: string | null; phone?: string | null }
export type ListParams = { status: string; page: number; limit: number }

export type AdminReturn = {
  id: number
  reason: string
  images: string[]
  status: 'pending' | 'approved' | 'rejected' | 'disputed'
  resolution_note: string | null
  dispute_reason: string | null
  created_at: string
  order: { id: number; order_number: string | null; total_amount: number | string | null; delivered_at: string | null }
  user: Person | null
  shop: { id: number; name: string; slug: string } | null
}

export type AdminRefund = {
  id: number
  amount: number | string
  reason: 'cancelled' | 'returned' | 'late_payment'
  status: 'pending' | 'done'
  reference: string | null
  completed_at: string | null
  created_at: string
  order: { id: number; order_number: string | null; payment_method: string | null } | null
  order_group: { group_number: string; payment_method: string | null }
  payment: { provider: string; txn_ref: string | null; momo_trans_id: string | null } | null
  user: Person
}

export const fetchReturns = async (
  params: ListParams
): Promise<{ requests: AdminReturn[]; pagination: Pagination }> =>
  (await axiosClient.get('/returns', { params })).data.data

export const resolveReturn = async (v: { id: number; action: 'approve' | 'reject'; note?: string }) =>
  (await axiosClient.patch(`/returns/${v.id}/resolve`, { action: v.action, note: v.note })).data

export const fetchRefunds = async (
  params: ListParams
): Promise<{ refunds: AdminRefund[]; pagination: Pagination }> =>
  (await axiosClient.get('/refunds', { params })).data.data

export const completeRefund = async (v: { id: number; reference: string }) =>
  (await axiosClient.patch(`/refunds/${v.id}/complete`, { reference: v.reference })).data
