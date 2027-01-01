import { useState } from 'react'
import { toast } from 'sonner'
import AdminPagination from '../../components/common/AdminPagination'
import Modal from '../../components/common/Modal'
import ReasonModal from '../../components/common/ReasonModal'
import SkeletonTable from '../../components/common/SkeletonTable'
import { useAdminReturns, useResolveReturn } from '../../hooks'
import { errMsg } from '../../services/opsService'
import type { AdminReturn } from '../../services/returnRefundService'
import { formatPrice } from '../../../client/utils/formatMoney'
import PhotoThumbs from '../../../client/components/common/PhotoThumbs'

const STATUSES = ['disputed', 'pending', 'approved', 'rejected']

export default function AdminReturnsPage() {
  const [status, setStatus] = useState('disputed')
  const [page, setPage] = useState(1)
  const [target, setTarget] = useState<{ request: AdminReturn; action: 'approve' | 'reject' } | null>(null)
  const { data, isLoading } = useAdminReturns({ status, page, limit: 10 })
  const resolve = useResolveReturn()
  const pg = data?.pagination
  const open = status === 'disputed' || status === 'pending'

  const decide = (note?: string) =>
    resolve.mutate(
      { id: target!.request.id, action: target!.action, note },
      {
        onSuccess: () => {
          toast.success(target!.action === 'approve' ? 'Return approved, refund added' : 'Return rejected')
          setTarget(null)
        },
        onError: e => toast.error(errMsg(e, 'Failed to save the decision'))
      }
    )

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Returns</h1>
        <p className="text-sm text-gray-500">
          Disputed: the shop refused and the buyer asked for a review. Your decision is final.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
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
                <th className="p-3">Shop</th>
                <th className="p-3">Buyer</th>
                <th className="p-3">Amount</th>
                <th className="p-3">Case</th>
                {open && <th className="p-3">Actions</th>}
              </tr>
            </thead>
            <tbody>
              {data?.requests.map(r => (
                <tr key={r.id} className="border-t align-top">
                  <td className="p-3 font-medium">{r.order.order_number || `#${r.order.id}`}</td>
                  <td className="p-3">{r.shop?.name ?? '-'}</td>
                  <td className="p-3">
                    {r.user?.name || '-'}
                    <div className="text-xs text-gray-500">{r.user?.email}</div>
                  </td>
                  <td className="p-3">{formatPrice(r.order.total_amount)}</td>
                  <td className="p-3 max-w-md space-y-1">
                    <p>Buyer: {r.reason}</p>
                    <PhotoThumbs urls={r.images} />
                    {r.resolution_note && <p>Decision note: {r.resolution_note}</p>}
                    {r.dispute_reason && <p>Dispute: {r.dispute_reason}</p>}
                  </td>
                  {open && (
                    <td className="p-3 space-x-2 whitespace-nowrap">
                      <button
                        className="px-2 py-1 bg-green-600 text-white rounded text-xs"
                        onClick={() => setTarget({ request: r, action: 'approve' })}
                      >
                        Approve
                      </button>
                      <button
                        className="px-2 py-1 border rounded text-xs"
                        onClick={() => setTarget({ request: r, action: 'reject' })}
                      >
                        Reject
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              {data?.requests.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-gray-500">
                    No {status} returns
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>
      {pg && <AdminPagination page={page} totalPages={pg.total_pages} totalItems={pg.total_count} onPageChange={setPage} />}

      {target?.action === 'approve' && (
        <Modal
          open
          onClose={() => setTarget(null)}
          title="Approve this return?"
          footer={
            <>
              <button className="px-3 py-2 border rounded text-sm" onClick={() => setTarget(null)}>
                Cancel
              </button>
              <button
                className="px-3 py-2 bg-green-600 text-white rounded text-sm disabled:opacity-50"
                disabled={resolve.isPending}
                onClick={() => decide()}
              >
                Approve return
              </button>
            </>
          }
        >
          <p className="text-sm text-gray-600">
            The items go back to stock and {formatPrice(target.request.order.total_amount)} is added to the refunds
            to send.
          </p>
        </Modal>
      )}
      {target?.action === 'reject' && (
        <ReasonModal
          title="Reject this return"
          description="The buyer sees this reason."
          confirmText="Reject return"
          pending={resolve.isPending}
          onClose={() => setTarget(null)}
          onConfirm={decide}
        />
      )}
    </div>
  )
}
