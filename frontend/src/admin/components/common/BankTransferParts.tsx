import { QRCodeSVG } from 'qrcode.react'
import { toast } from 'sonner'
import Modal from './Modal'
import type { BankTransfer, TransferOutcome } from '../../services/returnRefundService'
import { errMsg } from '../../services/opsService'

type Account = {
  bank_name: string | null
  bank_account_no: string | null
  bank_account_name: string | null
  transfer: BankTransfer | null
}
const vnd = (n: number) => `₫${n.toLocaleString('vi-VN')}`

/** VietQR code: a banking app scans it and fills in the account, the amount and the message. */
export function TransferQr({ row }: { row: Account }) {
  if (!row.transfer) return null
  const { amount_vnd, content, qr } = row.transfer
  return (
    <div className="mt-3 flex flex-wrap items-center gap-4 rounded border p-3">
      <QRCodeSVG value={qr} size={168} marginSize={2} title="VietQR code of this transfer" />
      <dl className="text-sm">
        {[
          ['Bank', row.bank_name],
          ['Account', row.bank_account_no],
          ['Holder', row.bank_account_name],
          ['Amount', vnd(amount_vnd)],
          ['Message', content]
        ].map(([k, v]) => (
          <div key={k} className="flex gap-2">
            <dt className="w-16 text-gray-500">{k}</dt>
            <dd className="font-medium">{v}</dd>
          </div>
        ))}
        <p className="mt-2 max-w-56 text-xs text-gray-500">
          Scan it with a banking app and check that the app shows the same holder before you pay.
        </p>
      </dl>
    </div>
  )
}

/** Asks once more, then lets payOS send the money. */
export function PayosTransferModal({
  title,
  row,
  send,
  onClose
}: {
  title: string
  row: Account & { id: number }
  send: {
    isPending: boolean
    mutate: (
      id: number,
      on: { onSuccess: (r: { outcome: TransferOutcome }) => void; onError: (e: unknown) => void; onSettled: () => void }
    ) => void
  }
  onClose: () => void
}) {
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      footer={
        <>
          <button className="px-3 py-2 border rounded text-sm" onClick={onClose}>
            Cancel
          </button>
          <button
            className="px-3 py-2 bg-gray-900 text-white rounded text-sm disabled:opacity-50"
            disabled={send.isPending}
            onClick={() =>
              send.mutate(row.id, {
                onSuccess: ({ outcome }) =>
                  outcome === 'done'
                    ? toast.success('The money has arrived')
                    : toast.info('payOS is working on it. The row updates by itself within minutes.'),
                onError: e => toast.error(errMsg(e, 'The transfer was not sent')),
                onSettled: onClose
              })
            }
          >
            {send.isPending ? 'Sending...' : 'Send money'}
          </button>
        </>
      }
    >
      <p className="text-sm text-gray-600">
        payOS sends {vnd(row.transfer?.amount_vnd ?? 0)} to {row.bank_account_name}, {row.bank_account_no} ({row.bank_name}
        ). This moves real money and cannot be undone.
      </p>
    </Modal>
  )
}

/** A transfer payOS is working on. Nobody can pay it by hand meanwhile, that could pay twice. */
export function PayosStatus({ row }: { row: { gateway_request_id: string | null; gateway_error: string | null } }) {
  return (
    <p className="max-w-64 whitespace-normal text-xs text-blue-800">
      {row.gateway_error ? `${row.gateway_error}. Checking with payOS` : 'On its way through payOS'} (
      {row.gateway_request_id}). This row updates by itself within minutes.
    </p>
  )
}
