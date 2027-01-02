import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { apiErrorMessage } from '../../../lib/apiError'
import AdminPagination from '../../../admin/components/common/AdminPagination'
import BankAccountForm from '../../../client/components/common/BankAccountForm'
import { formatPrice } from '../../../client/utils/formatMoney'
import { fetchMyPayouts, requestPayout } from '../../services/payoutService'

const STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: 'Waiting', cls: 'bg-yellow-100 text-yellow-800' },
  processing: { label: 'On its way', cls: 'bg-blue-100 text-blue-800' },
  paid: { label: 'Paid', cls: 'bg-green-100 text-green-700' },
  rejected: { label: 'Refused', cls: 'bg-red-100 text-red-700' }
}
const LIMIT = 5

/** Balance a shop can take out, the request form and past withdrawals. */
export default function PayoutPanel() {
  const qc = useQueryClient()
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState(false)
  const { data, error } = useQuery({
    queryKey: ['seller', 'payouts', page],
    queryFn: () => fetchMyPayouts({ page, limit: LIMIT })
  })
  const request = useMutation({
    mutationFn: requestPayout,
    onSuccess: () => {
      toast.success('Withdrawal requested')
      setOpen(false)
      setPage(1)
      qc.invalidateQueries({ queryKey: ['seller', 'payouts'] })
    },
    onError: err => toast.error(apiErrorMessage(err, 'Failed to request the withdrawal'))
  })

  if (error) {
    return (
      <div className="rounded border border-red-200 bg-red-50 p-4 text-red-700">
        Failed to load your balance. Please retry.
      </div>
    )
  }
  if (!data) return <div className="rounded-lg border bg-white p-4 text-gray-500">Loading balance...</div>

  const { balance } = data
  const canRequest = balance.available > 0 && balance.requested === 0
  return (
    <section className="rounded-lg border bg-white" aria-label="Withdrawals">
      <div className="flex flex-wrap items-end justify-between gap-4 p-4">
        <div>
          <div className="text-xs text-gray-500">Available to withdraw</div>
          <div className="mt-1 text-2xl font-semibold" data-testid="payout-available">
            {formatPrice(balance.available)}
          </div>
          <p className="mt-1 text-xs text-gray-500">
            {formatPrice(balance.on_hold)} on hold: an order is released {data.hold_days} days after delivery, once it can
            no longer be returned and the carrier has handed over the cash. Platform fee and withheld tax are already
            taken off.
          </p>
          {balance.requested > 0 && (
            <p className="mt-1 text-sm text-yellow-800">
              {formatPrice(balance.requested)} requested, waiting for the marketplace.
            </p>
          )}
        </div>
        {!open && (
          <button
            type="button"
            disabled={!canRequest}
            onClick={() => setOpen(true)}
            className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            Withdraw
          </button>
        )}
      </div>

      {open && (
        <div className="space-y-2 border-t p-4">
          <BankAccountForm
            initial={data.last_bank}
            submitLabel={`Withdraw ${formatPrice(balance.available)}`}
            pending={request.isPending}
            onSubmit={bank => request.mutate(bank)}
          />
          <button type="button" className="text-sm text-gray-600 underline" onClick={() => setOpen(false)}>
            Cancel
          </button>
        </div>
      )}

      {data.payouts.length > 0 && (
        <ul className="divide-y border-t text-sm">
          {data.payouts.map(p => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <div>
                <span className="font-semibold">{formatPrice(p.amount)}</span>{' '}
                <span className="text-gray-500">{new Date(p.created_at).toLocaleDateString()}</span>
                <div className="text-xs text-gray-500">
                  {p.bank_name} · {p.bank_account_no} · {p.bank_account_name}
                </div>
                {p.reference && <div className="text-xs text-gray-600">Transfer reference: {p.reference}</div>}
                {p.note && <div className="text-xs text-red-700">Reason: {p.note}</div>}
              </div>
              <span className={`rounded px-2 py-0.5 text-xs ${STATUS[p.status].cls}`}>{STATUS[p.status].label}</span>
            </li>
          ))}
        </ul>
      )}
      {data.pagination.total_pages > 1 && (
        <div className="border-t p-2">
          <AdminPagination
            page={page}
            totalPages={data.pagination.total_pages}
            totalItems={data.pagination.total_count}
            onPageChange={setPage}
          />
        </div>
      )}
    </section>
  )
}
