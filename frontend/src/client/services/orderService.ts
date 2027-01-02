import { toast } from 'sonner'
import axiosClient from '../../lib/axios'
import type { BankAccountInput } from '../components/common/BankAccountForm'

export type CreateOrderPayload = {
  items: Array<{
    product_id: number
    quantity: number
    color?: string | { name: string; code: string } | null
    variant_id?: number
  }>
  shipping_address: {
    name: string
    phone: string
    address: string
    province?: string
    district?: string
    ward?: string
    // Ma chuan danh muc 2 cap: server kiem va dung ten chuan, GHN bao phi theo ma
    province_code?: string
    ward_code?: string
  }
  invoice_request?: {
    company_name: string
    tax_code: string
    address?: string
    email?: string
  }
  payment_method: string
  // One platform voucher and one per shop
  coupon_codes?: string[]
  expected_total?: number
}

export type Order = {
  id: number
  order_number: string
  total_amount: number
  shipping_fee?: number | string | null
  status: string
  shipping_address: CreateOrderPayload['shipping_address'] | null
  payment_method: string | null
  created_at: string
  shop?: {
    id: number
    name: string
    slug: string
  }
  // Already taken off total_amount: by the shop voucher, and this order's share of the platform voucher
  shop_discount?: number | string
  platform_discount?: number | string
  coupon?: { code: string } | null
  order_group?: {
    id: number
    group_number: string
    coupon?: { code: string } | null
  }
  return_request?: {
    id: number
    status: 'pending' | 'approved' | 'rejected' | 'disputed'
    reason: string
    images: string[]
    resolution_note: string | null
    resolved_at: string | null
    dispute_reason: string | null
    disputed_at: string | null
  } | null
  // Last moment a return can be requested; null until delivered
  return_until?: string | null
  refund?: {
    id: number
    amount: number | string
    status: 'pending' | 'processing' | 'done'
    reference: string | null
    completed_at: string | null
    // The money goes by bank transfer: cash order, or the gateway refused the refund
    needs_bank: boolean
    bank_bin: string | null
    bank_name: string | null
    bank_account_no: string | null
    bank_account_name: string | null
  } | null
  invoice?: { id: number; invoice_number: string } | null
  order_items: Array<{
    id: number
    product_id: number
    quantity: number
    unit_price: number
    total_price: number
    color: string | null
    variant_id?: number | null
    product: {
      id: number
      variants?: Array<{ id: number; name: string }>
      name: string
      img: string[]
      image_url?: string
    }
  }>
}

export type OrderGroup = {
  id: number
  group_number: string
  subtotal_amount: number
  tier_discount: number
  coupon_discount: number
  total_amount: number
  payment_method: string | null
  created_at: string
}

// One checkout produces one OrderGroup with one Order per shop.
export type CreateOrderResponse = {
  message: string
  order_group: OrderGroup
  orders: Order[]
  subtotal?: number
  amountAfterTierDiscount?: number
  tierDiscount?: number
  tierDiscountRate?: number
  discount?: number
  shopDiscount?: number
  platformDiscount?: number
  shippingFee?: number
  finalAmount?: number
}

export const createOrder = async (
  payload: CreateOrderPayload
): Promise<CreateOrderResponse> => {
  const { data } = await axiosClient.post('/orders', payload)
  return data
}

export const fetchMyOrders = async (): Promise<Order[]> => {
  const { data } = await axiosClient.get('/orders/user/orders')
  return data
}

export const cancelMyOrder = async (orderId: number, reason?: string) => {
  const { data } = await axiosClient.patch(`/orders/${orderId}/cancel`, { reason })
  return data
}

// Request a return/refund on a delivered order
export const requestReturn = async (orderId: number, reason: string, images: File[] = []) => {
  const form = new FormData()
  form.append('order_id', String(orderId))
  form.append('reason', reason)
  images.forEach(f => form.append('images', f))
  const { data } = await axiosClient.post('/returns', form, {
    headers: { 'Content-Type': 'multipart/form-data' }
  })
  return data
}

export const saveRefundBankAccount = async (refundId: number, bank: BankAccountInput) =>
  (await axiosClient.put(`/refunds/${refundId}/bank-account`, bank)).data

// Ask the marketplace to review a return the shop refused
export const disputeReturn = async (requestId: number, reason: string) =>
  (await axiosClient.post(`/returns/${requestId}/dispute`, { reason })).data


export type ShippingQuote = {
  shops: Array<{ shop_id: number; shop_name: string; subtotal: number; weight_grams: number; shipping: number }>
  total: number
}

export const quoteShipping = async (payload: {
  items: Array<{ product_id: number; quantity: number; variant_id?: number }>
  shipping_address: CreateOrderPayload['shipping_address']
}): Promise<ShippingQuote> => {
  const { data } = await axiosClient.post('/shipping/quote', payload)
  return data.data
}

export type ShipmentEvent = { id: number; status: string; description: string | null; occurred_at: string }
export type Shipment = {
  id: number
  order_id: number
  carrier: string
  tracking_code: string | null
  status: string
  fee_vnd: number
  cod_amount_vnd: number
  events: ShipmentEvent[]
}

export const fetchShipment = async (orderId: number): Promise<Shipment | null> => {
  const { data } = await axiosClient.get(`/shipments/orders/${orderId}`)
  return data.data ?? null
}

export const reportNotReceived = async (orderId: number, note?: string) =>
  (await axiosClient.post(`/shipments/orders/${orderId}/not-received`, { note })).data

// Fetch with the auth token, then open the HTML in a new tab via Blob URL
export const openInvoiceHtml = async (invoiceId: number) => {
  // Mo tab rong dong bo (con trong user gesture) roi moi await, tranh bi chan popup
  const w = window.open('', '_blank')
  if (!w) return void toast.error('Allow pop-ups to view')
  try {
    const { data } = await axiosClient.get(`/invoices/${invoiceId}/html`, {
      responseType: 'text',
      transformResponse: r => r
    })
    const url = URL.createObjectURL(new Blob([data], { type: 'text/html' }))
    w.location.href = url
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } catch (e) {
    w.close()
    throw e
  }
}

export const sendPhoneOtp = async (phone: string) => {
  const { data } = await axiosClient.post('/auth/phone/otp', { phone })
  return data as { message: string; data: { phone: string; expires_in: number; dev_code?: string } }
}

export const verifyPhoneOtp = async (phone: string, code: string) => {
  const { data } = await axiosClient.post('/auth/phone/verify', { phone, code })
  return data
}
