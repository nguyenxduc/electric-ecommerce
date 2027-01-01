import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  completeRefund,
  fetchRefunds,
  fetchReturns,
  resolveReturn,
  type ListParams
} from '../services/returnRefundService'

export const useAdminReturns = (params: ListParams) =>
  useQuery({ queryKey: ['admin', 'returns', params], queryFn: () => fetchReturns(params) })

export const useAdminRefunds = (params: ListParams) =>
  useQuery({ queryKey: ['admin', 'refunds', params], queryFn: () => fetchRefunds(params) })

// Both change the lists and the to-do counts
const useAdminMutation = <V>(mutationFn: (v: V) => Promise<unknown>) => {
  const qc = useQueryClient()
  return useMutation({ mutationFn, onSuccess: () => qc.invalidateQueries({ queryKey: ['admin'] }) })
}
export const useResolveReturn = () => useAdminMutation(resolveReturn)
export const useCompleteRefund = () => useAdminMutation(completeRefund)
