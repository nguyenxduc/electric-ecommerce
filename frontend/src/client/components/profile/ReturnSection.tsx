import { useEffect, useMemo, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { apiErrorMessage } from '../../../lib/apiError'
import { disputeReturn, requestReturn, saveRefundBankAccount, type Order } from '../../services/orderService'
import { acceptImages, IMAGE_TYPES, MAX_IMAGES } from '../../utils/imageFiles'
import { formatPrice } from '../../utils/formatMoney'
import BankAccountForm, { type BankAccountInput } from '../common/BankAccountForm'
import PhotoThumbs from '../common/PhotoThumbs'

// The server decides (return.service.js); this only hides a button that would be refused
const DISPUTE_WINDOW_MS = 7 * 86_400_000

const RETURN_STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: 'Waiting for the shop', cls: 'bg-yellow-50 border-yellow-200 text-yellow-800' },
  disputed: { label: 'Under marketplace review', cls: 'bg-yellow-50 border-yellow-200 text-yellow-800' },
  approved: { label: 'Approved', cls: 'bg-green-50 border-green-200 text-green-800' },
  rejected: { label: 'Rejected', cls: 'bg-red-50 border-red-200 text-red-800' }
}

const date = (v: string) => new Date(v).toLocaleDateString()

type Props = {
  orderId: number
  status: string
  request: Order['return_request']
  refund: Order['refund']
  returnUntil: string | null | undefined
  onChanged: () => void
}

/** Return request, dispute and refund of one order. */
export default function ReturnSection({ orderId, status, request, refund, returnUntil, onChanged }: Props) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [photos, setPhotos] = useState<File[]>([])
  const previews = useMemo(() => photos.map(f => URL.createObjectURL(f)), [photos])
  useEffect(() => () => previews.forEach(URL.revokeObjectURL), [previews])

  const canRequest = status === 'delivered' && !request && !!returnUntil
  const windowOpen = canRequest && new Date(returnUntil!) > new Date()
  const canDispute =
    request?.status === 'rejected' &&
    !request.disputed_at &&
    !!request.resolved_at &&
    Date.now() - new Date(request.resolved_at).getTime() < DISPUTE_WINDOW_MS

  const send = useMutation({
    mutationFn: () =>
      canDispute ? disputeReturn(request!.id, text.trim()) : requestReturn(orderId, text.trim(), photos),
    onSuccess: () => {
      toast.success(canDispute ? 'Sent to the marketplace for review' : 'Return request sent to the shop')
      onChanged()
    },
    onError: err => toast.error(apiErrorMessage(err, 'Failed to send your request'))
  })

  const needsBank = !!refund?.needs_bank
  const saveBank = useMutation({
    mutationFn: (bank: BankAccountInput) => saveRefundBankAccount(refund!.id, bank),
    onSuccess: () => {
      toast.success('Bank account saved')
      onChanged()
    },
    onError: err => toast.error(apiErrorMessage(err, 'Failed to save your bank account'))
  })

  return (
    <>
      {refund && (
        <div
          className={`mb-4 border rounded-lg px-4 py-3 text-sm ${
            refund.status === 'done'
              ? 'bg-green-50 border-green-200 text-green-800'
              : 'bg-blue-50 border-blue-200 text-blue-800'
          }`}
        >
          <p className="font-medium">
            Refund of {formatPrice(refund.amount)}: {refund.status === 'done' ? 'sent' : 'being processed'}
          </p>
          <p className="mt-1">
            {refund.status === 'done'
              ? `Sent on ${refund.completed_at ? date(refund.completed_at) : '-'}. Transfer reference: ${refund.reference}`
              : needsBank && !refund.bank_account_no
                ? 'We will send it by bank transfer. Tell us which account should receive the money.'
                : 'We will notify you when the money is on its way.'}
          </p>
          {needsBank && (
            <div className="mt-3">
              <BankAccountForm
                initial={refund}
                submitLabel={refund.bank_account_no ? 'Change bank account' : 'Save bank account'}
                pending={saveBank.isPending}
                onSubmit={bank => saveBank.mutate(bank)}
              />
            </div>
          )}
        </div>
      )}
      {request && (
        <div className={`mb-4 border rounded-lg px-4 py-3 text-sm ${RETURN_STATUS[request.status]?.cls ?? ''}`}>
          <p className="font-medium">Return request: {RETURN_STATUS[request.status]?.label ?? request.status}</p>
          <p className="mt-1">Reason: {request.reason}</p>
          <PhotoThumbs urls={request.images} />
          {request.resolution_note && (
            <p className="mt-1">
              {request.disputed_at && request.status !== 'disputed' ? 'Marketplace' : 'Shop'} note:{' '}
              {request.resolution_note}
            </p>
          )}
          {request.dispute_reason && <p className="mt-1">Your dispute: {request.dispute_reason}</p>}
        </div>
      )}
      {canRequest && !windowOpen && (
        <p className="mb-4 text-sm text-gray-500">The return period ended on {date(returnUntil!)}.</p>
      )}
      {(windowOpen || canDispute) && !open && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <button
            onClick={() => setOpen(true)}
            className="px-4 py-2 border-2 border-orange-500 text-orange-600 rounded hover:bg-orange-50"
          >
            {canDispute ? 'Ask the marketplace to review' : 'Request Return'}
          </button>
          {windowOpen && <span className="text-sm text-gray-500">Until {date(returnUntil!)}</span>}
        </div>
      )}
      {open && (
        <div className="mb-4 bg-white border rounded-lg p-4 space-y-3">
          <label htmlFor="return-text" className="block font-medium text-sm">
            {canDispute ? 'Why is the shop’s decision wrong?' : 'Why do you want to return this order?'}
          </label>
          <textarea
            id="return-text"
            className="w-full border rounded px-3 py-2 text-sm min-h-[80px]"
            placeholder="e.g. Product arrived damaged"
            maxLength={1000}
            value={text}
            onChange={e => setText(e.target.value)}
          />
          {!canDispute && (
            <div>
              <label htmlFor="return-photos" className="block text-sm text-gray-600">
                Photos of the problem ({photos.length}/{MAX_IMAGES}), JPG, PNG or WebP up to 2MB
              </label>
              <input
                id="return-photos"
                type="file"
                multiple
                accept={IMAGE_TYPES.join(',')}
                className="mt-1 block text-sm"
                onChange={e => {
                  const picked = Array.from(e.target.files || [])
                  e.target.value = ''
                  setPhotos(prev => [...prev, ...acceptImages(picked, MAX_IMAGES - prev.length)])
                }}
              />
              <div className="mt-2 flex flex-wrap gap-3">
                {previews.map((url, i) => (
                  <div key={url} className="text-center">
                    <img src={url} alt={photos[i].name} className="h-16 w-16 rounded-lg object-cover" />
                    <button
                      type="button"
                      className="text-xs text-red-600 hover:underline"
                      onClick={() => setPhotos(prev => prev.filter((_, j) => j !== i))}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
          {/* On the left: the floating support button sits bottom right */}
          <div className="flex gap-2">
            <button
              className="px-4 py-2 text-sm bg-orange-500 text-white rounded hover:bg-orange-600 disabled:opacity-60"
              disabled={send.isPending || !text.trim()}
              onClick={() => send.mutate()}
            >
              {send.isPending ? 'Sending...' : 'Send request'}
            </button>
            <button className="px-4 py-2 text-sm border rounded" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </>
  )
}
