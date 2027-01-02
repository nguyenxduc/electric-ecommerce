import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  completeRefund,
  fetchRefunds,
  fetchReturns,
  isPayosTransfer,
  reopenRefund,
  resolveReturn,
  sendGatewayRefund,
  transferRefund,
  type ListParams
} from '../services/returnRefundService'
import { completePayout, fetchPayouts, rejectPayout, transferPayout } from '../../seller/services/payoutService'

export const useAdminReturns = (params: ListParams) =>
  useQuery({ queryKey: ['admin', 'returns', params], queryFn: () => fetchReturns(params) })

// A transfer on its way closes on the server within minutes
const pollWhileSending = (rows?: Parameters<typeof isPayosTransfer>[0][]) => (rows?.some(isPayosTransfer) ? 15_000 : false)

export const useAdminRefunds = (params: ListParams) =>
  useQuery({
    queryKey: ['admin', 'refunds', params],
    queryFn: () => fetchRefunds(params),
    refetchInterval: q => pollWhileSending(q.state.data?.refunds)
  })

export const useAdminPayouts = (params: ListParams) =>
  useQuery({
    queryKey: ['admin', 'payouts', params],
    queryFn: () => fetchPayouts(params),
    refetchInterval: q => pollWhileSending(q.state.data?.payouts)
  })

// All of them change the lists and the to-do counts. Also after an error: a refused refund
// changes its row too.
const useAdminMutation = <V, T>(mutationFn: (v: V) => Promise<T>) => {
  const qc = useQueryClient()
  return useMutation({ mutationFn, onSettled: () => qc.invalidateQueries({ queryKey: ['admin'] }) })
}
export const useResolveReturn = () => useAdminMutation(resolveReturn)
export const useCompleteRefund = () => useAdminMutation(completeRefund)
export const useSendGatewayRefund = () => useAdminMutation(sendGatewayRefund)
export const useTransferRefund = () => useAdminMutation(transferRefund)
export const useTransferPayout = () => useAdminMutation(transferPayout)
export const useReopenRefund = () => useAdminMutation(reopenRefund)
export const useCompletePayout = () => useAdminMutation(completePayout)
export const useRejectPayout = () => useAdminMutation(rejectPayout)
