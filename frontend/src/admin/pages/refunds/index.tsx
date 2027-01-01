import { useState } from 'react'
import { toast } from 'sonner'
import AdminPagination from '../../components/common/AdminPagination'
import Modal from '../../components/common/Modal'
import SkeletonTable from '../../components/common/SkeletonTable'
import { useAdminRefunds, useCompleteRefund } from '../../hooks'
import { errMsg } from '../../services/opsService'
import type { AdminRefund } from '../../services/returnRefundService'
import { formatPrice } from '../../../client/utils/formatMoney'

const STATUSES = ['pending', 'done']
const REASON_LABEL: Record<AdminRefund['reason'], string> = {
  cancelled: 'Order cancelled after payment',
  returned: 'Return approved',
  late_payment: 'Paid twice or after a cancellation'
}
const orderOf = (r: AdminRefund) => r.order?.order_number ?? r.order_group.group_number
const methodOf = (r: AdminRefund) => r.payment?.provider ?? r.order_group.payment_method ?? '-'

export default function AdminRefundsPage() {
  const [status, setStatus] = useState('pending')
  const [page, setPage] = useState(1)
  const [target, setTarget] = useState<AdminRefund | null>(null)
  const [reference, setReference] = useState('')
  const { data, isLoading } = useAdminRefunds({ status, page, limit: 10 })
  const complete = useCompleteRefund()
  const pg = data?.pagination
  const close = () => {
    setTarget(null)
    setReference('')
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Refunds</h1>
        <p className="text-sm text-gray-500">
          This page does not move money. Send it first (payment gateway or bank transfer), then record the reference.
        </p>
      </div>

      <div className="flex gap-2">
        {STATUSES.map(s => (
          <button
            key={s}
            onClick={() => {
              setStatus(s)
              setPage(1)
            }}
            className={`px-3 py-1.5 rounded text-sm border capitalize ${status === s ? 'bg-gray-900 text-white' : 'bg-white'}`}
          >
            {s}
          </button>
        ))}
      </div>

      <div className="bg-white border rounded-lg overflow-x-auto">
        {isLoading ? (
          <SkeletonTable rows={5} cols={6} />
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left">
              <tr>
                <th className="p-3">Order</th>
                <th className="p-3">Buyer</th>
                <th className="p-3">Amount</th>
                <th className="p-3">Paid with</th>
                <th className="p-3">Reason</th>
                <th className="p-3">Owed since</th>
                <th className="p-3">{status === 'pending' ? 'Actions' : 'Reference'}</th>
              </tr>
            </thead>
            <tbody>
              {data?.refunds.map(r => (
                <tr key={r.id} className="border-t align-top">
                  <td className="p-3 font-medium">{orderOf(r)}</td>
                  <td className="p-3">
                    {r.user.name || '-'}
                    <div className="text-xs text-gray-500">{r.user.email}</div>
                    <div className="text-xs text-gray-500">{r.user.phone}</div>
                  </td>
                  <td className="p-3 font-semibold">{formatPrice(r.amount)}</td>
                  <td className="p-3">
                    <span className="uppercase">{methodOf(r)}</span>
                    <div className="text-xs text-gray-500">{r.payment?.momo_trans_id ?? r.payment?.txn_ref}</div>
                  </td>
                  <td className="p-3">{REASON_LABEL[r.reason]}</td>
                  <td className="p-3">{new Date(r.created_at).toLocaleDateString()}</td>
                  <td className="p-3 whitespace-nowrap">
                    {r.status === 'pending' ? (
                      <button
                        className="px-2 py-1 bg-gray-900 text-white rounded text-xs"
                        onClick={() => setTarget(r)}
                      >
                        Mark as sent
                      </button>
                    ) : (
                      r.reference
                    )}
                  </td>
                </tr>
              ))}
              {data?.refunds.length === 0 && (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-gray-500">
                    No {status} refunds
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>
      {pg && <AdminPagination page={page} totalPages={pg.total_pages} totalItems={pg.total_count} onPageChange={setPage} />}

      {target && (
        <Modal
          open
          onClose={close}
          title={`Refund for ${orderOf(target)}`}
          footer={
            <>
              <button className="px-3 py-2 border rounded text-sm" onClick={close}>
                Cancel
              </button>
              <button
                className="px-3 py-2 bg-gray-900 text-white rounded text-sm disabled:opacity-50"
                disabled={!reference.trim() || complete.isPending}
                onClick={() =>
                  complete.mutate(
                    { id: target.id, reference: reference.trim() },
                    {
                      onSuccess: () => {
                        toast.success('Refund recorded, the buyer is notified')
                        close()
                      },
                      onError: e => toast.error(errMsg(e, 'Failed to record the refund'))
                    }
                  )
                }
              >
                Confirm
              </button>
            </>
          }
        >
          <p className="text-sm text-gray-600">
            Confirm that you sent {formatPrice(target.amount)} to {target.user.name || target.user.email}. This cannot
            be undone.
          </p>
          <label className="mt-3 block text-sm text-gray-600">
            Transfer reference (shown to the buyer)
            <input
              className="mt-1 w-full border rounded px-3 py-2 text-sm"
              maxLength={100}
              value={reference}
              onChange={e => setReference(e.target.value)}
            />
          </label>
        </Modal>
      )}
    </div>
  )
}
