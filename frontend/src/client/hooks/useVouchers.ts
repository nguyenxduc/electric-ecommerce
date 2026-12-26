import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  claimCoupon,
  getMyCoupons,
  quoteCoupons,
  type VoucherCart
} from '../services/couponService'
import { getShopVouchers } from '../services/shopService'

export const useMyVouchers = () =>
  useQuery({
    queryKey: ['coupons', 'my'],
    queryFn: getMyCoupons,
    staleTime: 60 * 1000
  })

export const useShopVouchers = (slug: string) =>
  useQuery({
    queryKey: ['shop-vouchers', slug],
    queryFn: () => getShopVouchers(slug)
  })

// Vouchers for the current cart (checkout): the list, and what the chosen ones save together
export const useVoucherQuote = (cart: VoucherCart, codes: string[] | null, enabled: boolean) =>
  useQuery({
    queryKey: ['coupons', 'quote', cart, codes],
    queryFn: () => quoteCoupons(cart, codes),
    enabled,
    // Changing a voucher keeps the current prices on screen until the new ones arrive.
    // Prices of another cart are wrong, so those are never kept.
    placeholderData: (previous, query) =>
      JSON.stringify(query?.queryKey[2]) === JSON.stringify(cart) ? previous : undefined
  })

// Luu voucher: lam moi kho, danh sach cua shop va danh sach o checkout
export const useClaimVoucher = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: claimCoupon,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['coupons'] })
      qc.invalidateQueries({ queryKey: ['shop-vouchers'] })
    }
  })
}
