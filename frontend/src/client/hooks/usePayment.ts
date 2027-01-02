import { useQuery } from '@tanstack/react-query'
import { getBanks, getPaymentMethods, verifyVnpayReturn } from '../services/paymentService'

export const usePaymentMethods = () =>
  useQuery({ queryKey: ['payment-methods'], queryFn: getPaymentMethods })

// Trang ket qua VNPay: server kiem chu ky + ghi ket qua, tra trang thai that.
// Khong retry: chu ky sai / so tien lech la loi cuoi, goi lai van vay.
export const useVnpayReturn = (search: string, enabled: boolean) =>
  useQuery({
    queryKey: ['vnpay-return', search],
    queryFn: () => verifyVnpayReturn(search),
    enabled,
    retry: false,
    staleTime: Infinity
  })

export const useBanks = () => useQuery({ queryKey: ['banks'], queryFn: getBanks, staleTime: Infinity })
