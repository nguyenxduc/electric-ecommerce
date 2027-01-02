import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  completeMockVerification,
  getMyShopVerification,
  sendIdentityPhotos,
  startShopVerification
} from '../services/shopService'

export const SHOP_VERIFICATION_KEY = ['my-shop-verification']

/** Trang thai KYC cua shop minh; dang cho ket qua thi hoi lai moi 5 giay. */
export const useMyShopVerification = (enabled: boolean) =>
  useQuery({
    queryKey: SHOP_VERIFICATION_KEY,
    queryFn: getMyShopVerification,
    enabled,
    retry: false,
    refetchInterval: q => (q.state.data?.verification?.status === 'pending' ? 5000 : false)
  })

export const useStartShopVerification = () =>
  useMutation({ mutationFn: startShopVerification })

export const useSendIdentityPhotos = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: sendIdentityPhotos,
    onSuccess: () => qc.invalidateQueries({ queryKey: SHOP_VERIFICATION_KEY })
  })
}

export const useCompleteMockVerification = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: completeMockVerification,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: SHOP_VERIFICATION_KEY })
      qc.invalidateQueries({ queryKey: ['my-shop'] })
    }
  })
}
