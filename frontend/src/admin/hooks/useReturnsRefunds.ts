import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  completeRefund,
  fetchRefunds,
  fetchReturns,
  reopenRefund,
  resolveReturn,
  sendGatewayRefund,
  type ListParams
} from '../services/returnRefundService'
import { completePayout, fetchPayouts, rejectPayout } from '../../seller/services/payoutService'

export const useAdminReturns = (params: ListParams) =>
  useQuery({ queryKey: ['admin', 'returns', params], queryFn: () => fetchReturns(params) })

export const useAdminRefunds = (params: ListParams) =>
  useQuery({ queryKey: ['admin', 'refunds', params], queryFn: () => fetchRefunds(params) })

export const useAdminPayouts = (params: ListParams) =>
  useQuery({ queryKey: ['admin', 'payouts', params], queryFn: () => fetchPayouts(params) })

// All of them change the lists and the to-do counts. Also after an error: a refused refund
// changes its row too.
const useAdminMutation = <V, T>(mutationFn: (v: V) => Promise<T>) => {
  const qc = useQueryClient()
  return useMutation({ mutationFn, onSettled: () => qc.invalidateQueries({ queryKey: ['admin'] }) })
}
export const useResolveReturn = () => useAdminMutation(resolveReturn)
export const useCompleteRefund = () => useAdminMutation(completeRefund)
export const useSendGatewayRefund = () => useAdminMutation(sendGatewayRefund)
export const useReopenRefund = () => useAdminMutation(reopenRefund)
export const useCompletePayout = () => useAdminMutation(completePayout)
export const useRejectPayout = () => useAdminMutation(rejectPayout)
