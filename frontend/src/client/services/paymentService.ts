import axiosClient from '../../lib/axios'

type CreateVnpayPaymentPayload = {
  // So tien server tu tinh tu checkout, khong gui tu client
  order_group_id: number
  orderInfo?: string
  bankCode?: string
}

export type PaymentMethod = 'cod' | 'momo' | 'vnpay'

// What the server accepts now: a gateway without keys, or switched off by an admin, is left out
export const getPaymentMethods = async () => {
  const { data } = await axiosClient.get<{ data: { methods: PaymentMethod[] } }>('/payments/methods')
  return data.data.methods
}

/** Banks a refund or a seller payout can be sent to. */
export const getBanks = async () =>
  (await axiosClient.get<{ data: { bin: string; name: string }[] }>('/payments/banks')).data.data

export const createVnpayPayment = async (payload: CreateVnpayPaymentPayload) => {
  const { data } = await axiosClient.post<{ paymentUrl: string; txnRef: string }>(
    '/payments/vnpay',
    payload
  )
  return data
}

export type VnpayReturnResult = {
  status: 'pending' | 'paid' | 'failed' | 'expired' | 'canceled'
  order_group_id: string
  group_number: string | null
  amount: number
  amount_vnd: number | null
  response_code: string | null
}

// Gui nguyen query VNPay tra ve de server kiem chu ky va tra trang thai that
export const verifyVnpayReturn = async (search: string) => {
  const { data } = await axiosClient.get<{ success: boolean; data: VnpayReturnResult }>(
    `/payments/vnpay-return${search.startsWith('?') ? search : `?${search}`}`
  )
  return data.data
}

type CreateBankTransferQRPayload = {
  amount: number
  orderInfo?: string
}

type CreateMomoPaymentPayload = CreateBankTransferQRPayload & {
  // Link MoMo payment to the checkout (order group) for IPN updates.
  // Amount is derived server-side from the order group total.
  order_group_id?: number
  orderNumber?: string
}

export type BankTransferQRResponse = {
  qrUrl?: string
  payUrl?: string
  deeplink?: string
  orderId: string
  requestId?: string
  amount: number
  partnerCode?: string
  resultCode?: number
  message?: string
  orderInfo: string
}

export const createBankTransferQR = async (payload: CreateBankTransferQRPayload) => {
  const { data } = await axiosClient.post<BankTransferQRResponse>(
    '/payments/bank-transfer-qr',
    payload
  )
  return data
}

export const createMomoPayment = async (payload: CreateMomoPaymentPayload) => {
  const { data } = await axiosClient.post<BankTransferQRResponse>('/payments/momo', payload)
  return data
}


// "Pay now" cho checkout MoMo chua tra: server tu tinh so tien va kiem quyen so huu
export const retryMomoPayment = async (orderGroupId: number) => {
  const { data } = await axiosClient.post<BankTransferQRResponse>('/payments/momo/retry', {
    order_group_id: orderGroupId
  })
  return data
}
