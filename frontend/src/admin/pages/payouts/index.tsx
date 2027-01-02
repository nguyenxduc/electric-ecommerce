import { useState } from 'react'
import { toast } from 'sonner'
import AdminPagination from '../../components/common/AdminPagination'
import Modal from '../../components/common/Modal'
import ReasonModal from '../../components/common/ReasonModal'
import SkeletonTable from '../../components/common/SkeletonTable'
import { PayosStatus, PayosTransferModal, TransferQr } from '../../components/common/BankTransferParts'
import { useAdminPayouts, useCompletePayout, useRejectPayout, useTransferPayout } from '../../hooks'
import { errMsg } from '../../services/opsService'
import type { AdminPayout } from '../../../seller/services/payoutService'
import { formatPrice } from '../../../client/utils/formatMoney'

const STATUSES = ['pending', 'paid', 'rejected']

export default function AdminPayoutsPage() {
  const [status, setStatus] = useState('pending')
  const [page, setPage] = useState(1)
  const [paying, setPaying] = useState<AdminPayout | null>(null)
  const [refusing, setRefusing] = useState<AdminPayout | null>(null)
  const [sending, setSending] = useState<AdminPayout | null>(null)
  const [reference, setReference] = useState('')
  const { data, isLoading } = useAdminPayouts({ status, page, limit: 10 })
  const complete = useCompletePayout()
  const reject = useRejectPayout()
  const transfer = useTransferPayout()
  const pg = data?.pagination
  const close = () => {
    setPaying(null)
    setReference('')
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Seller Payouts</h1>
        <p className="text-sm text-gray-500">
          {data?.can_transfer
            ? 'payOS sends the money when you press "Send with payOS". You can also transfer it yourself and record the reference.'
            : '"Pay by QR" shows a code for your banking app. Make the transfer first, then record its reference.'}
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
          <SkeletonTable rows={5} cols={5} />
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left">
              <tr>
                <th className="p-3">Shop</th>
                <th className="p-3">Amount</th>
                <th className="p-3">Bank account</th>
                <th className="p-3">Requested</th>
                <th className="p-3">{status === 'pending' ? 'Actions' : status === 'paid' ? 'Reference' : 'Reason'}</th>
              </tr>
            </thead>
            <tbody>
              {data?.payouts.map(p => (
                <tr key={p.id} className="border-t align-top">
                  <td className="p-3 font-medium">
                    {p.shop.name}
                    {p.shop.status !== 'active' && (
                      <div className="text-xs font-normal text-red-700">Shop is {p.shop.status}</div>
                    )}
                  </td>
                  <td className="p-3 font-semibold">{formatPrice(p.amount)}</td>
                  <td className="p-3">
                    {p.bank_account_no}
                    <div className="text-xs text-gray-500">
                      {p.bank_name} · {p.bank_account_name}
                    </div>
                  </td>
                  <td className="p-3">{new Date(p.created_at).toLocaleDateString()}</td>
                  <td className="p-3">
                    {p.status === 'processing' ? (
                      <PayosStatus row={p} />
                    ) : p.status === 'pending' ? (
                      <div className="flex gap-2 whitespace-nowrap">
                        {p.transfer && data.can_transfer && (
                          <button className="px-2 py-1 bg-gray-900 text-white rounded text-xs" onClick={() => setSending(p)}>
                            Send with payOS
                          </button>
                        )}
                        <button className="px-2 py-1 border rounded text-xs" onClick={() => setPaying(p)}>
                          {p.transfer ? 'Pay by QR' : 'Mark as paid'}
                        </button>
                        <button className="px-2 py-1 border rounded text-xs" onClick={() => setRefusing(p)}>
                          Refuse
                        </button>
                      </div>
                    ) : (
                      (p.reference ?? p.note)
                    )}
                    {p.status === 'pending' && p.gateway_error && (
                      <p className="mt-1 max-w-64 text-xs text-red-700">{p.gateway_error}</p>
                    )}
                  </td>
                </tr>
              ))}
              {data?.payouts.length === 0 && (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-gray-500">
                    No {status} withdrawals
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>
      {pg && <AdminPagination page={page} totalPages={pg.total_pages} totalItems={pg.total_count} onPageChange={setPage} />}

      {paying && (
        <Modal
          open
          onClose={close}
          title={`Payout to ${paying.shop.name}`}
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
                    { id: paying.id, reference: reference.trim() },
                    {
                      onSuccess: () => {
                        toast.success('Payout recorded, the shop is notified')
                        close()
                      },
                      onError: e => toast.error(errMsg(e, 'Failed to record the payout'))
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
            Confirm that you sent {formatPrice(paying.amount)} to {paying.bank_account_name}, {paying.bank_account_no} (
            {paying.bank_name}). This cannot be undone.
          </p>
          <TransferQr row={paying} />
          <label className="mt-3 block text-sm text-gray-600">
            Transfer reference (shown to the shop)
            <input
              className="mt-1 w-full border rounded px-3 py-2 text-sm"
              maxLength={100}
              value={reference}
              onChange={e => setReference(e.target.value)}
            />
          </label>
        </Modal>
      )}
      {sending && (
        <PayosTransferModal
          title={`Payout to ${sending.shop.name}`}
          row={sending}
          send={transfer}
          onClose={() => setSending(null)}
        />
      )}
      {refusing && (
        <ReasonModal
          title={`Refuse the payout to ${refusing.shop.name}`}
          description="The shop sees this reason and can request again."
          confirmText="Refuse"
          pending={reject.isPending}
          onClose={() => setRefusing(null)}
          onConfirm={note =>
            reject.mutate(
              { id: refusing.id, note },
              {
                onSuccess: () => {
                  toast.success('Payout refused, the shop is notified')
                  setRefusing(null)
                },
                onError: e => toast.error(errMsg(e, 'Failed to refuse the payout'))
              }
            )
          }
        />
      )}
    </div>
  )
}
