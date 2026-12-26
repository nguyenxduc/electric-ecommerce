import { X, Store, TicketPercent } from 'lucide-react'
import { toast } from 'sonner'
import type { AppliedVoucher, QuotedVoucher, VoucherShop } from '../../services/couponService'
import { useClaimVoucher } from '../../hooks/useVouchers'
import { apiErrorMessage } from '../../../lib/apiError'
import { formatPrice } from '../../utils/formatMoney'
import { voucherTerms, voucherTitle, voucherValidity } from '../../utils/voucherText'

type Props = {
  vouchers: QuotedVoucher[]
  loading: boolean
  amount: number
  applied: AppliedVoucher[]
  onApply: (v: QuotedVoucher) => void
  onRemove: (v: QuotedVoucher) => void
  onClose: () => void
}

type Level = { shop: VoucherShop | null; vouchers: QuotedVoucher[] }

// Usable first, then saved before not saved, then the bigger discount
const rank = (v: QuotedVoucher) => Number(v.applicable) * 2 + Number(v.claimed)

// One section per level: the platform first, then the shops. A shop whose
// vouchers fit nothing in this cart goes last.
const toLevels = (vouchers: QuotedVoucher[]): Level[] => {
  const levels = new Map<string, Level>()
  for (const v of vouchers) {
    const key = v.shop ? String(v.shop.id) : 'platform'
    if (!levels.has(key)) levels.set(key, { shop: v.shop ?? null, vouchers: [] })
    levels.get(key)!.vouchers.push(v)
  }
  const order = (l: Level) => (!l.shop ? 0 : l.vouchers.some(v => v.applicable) ? 1 : 2)
  return [...levels.values()]
    .map(l => ({
      ...l,
      vouchers: [...l.vouchers].sort((a, b) => rank(b) - rank(a) || b.discount - a.discount)
    }))
    .sort((a, b) => order(a) - order(b))
}

// Voucher picker of the checkout page: saved vouchers and those that can be saved,
// from the platform and the shops in the cart. One platform voucher and one voucher
// per shop can be used together. The backend (/coupons/quote) works out what each
// one saves, or why it cannot be used.
export default function VoucherPicker({
  vouchers,
  loading,
  amount,
  applied,
  onApply,
  onRemove,
  onClose
}: Props) {
  const claim = useClaimVoucher()
  const saved = applied.reduce((sum, v) => sum + v.discount, 0)

  const renderVoucher = (v: QuotedVoucher) => {
    const isApplied = applied.some(a => a.code === v.code)
    return (
      <div
        key={v.id}
        data-testid={`checkout-voucher-${v.code}`}
        className={`rounded-xl border px-4 py-3 flex items-center justify-between gap-3 ${
          isApplied
            ? 'border-blue-500 bg-blue-50'
            : v.applicable
              ? 'border-blue-100 bg-blue-50/30'
              : 'border-gray-200 bg-gray-50'
        }`}
      >
        <div className={`min-w-0 ${v.applicable ? '' : 'opacity-70'}`}>
          <p className="text-sm font-semibold text-blue-900">
            {voucherTitle(v)}{' '}
            <span className="font-mono text-xs font-normal text-gray-600">{v.code}</span>
          </p>
          <p className="text-xs text-gray-600 mt-1">
            {voucherTerms(v)} · {voucherValidity(v)}
          </p>
          {v.applicable ? (
            <p className="text-xs text-green-700 mt-1">Save {formatPrice(v.discount)}</p>
          ) : (
            <p className="text-xs text-red-500 mt-1">
              {v.reason}
              {/* A platform voucher looks at the whole order: say how much is missing */}
              {!v.shop && Number(v.min_order) > amount &&
                ` · Add ${formatPrice(Number(v.min_order) - amount)} more to use it`}
            </p>
          )}
        </div>
        {!v.claimed ? (
          <button
            type="button"
            disabled={claim.isPending}
            onClick={() =>
              claim.mutate(v.id, {
                onSuccess: () => toast.success(`Collected ${v.code}`),
                onError: err => toast.error(apiErrorMessage(err, 'Cannot collect this voucher'))
              })
            }
            className="shrink-0 px-3 py-2 text-sm border border-rose-400 text-rose-600 rounded hover:bg-rose-50 disabled:opacity-50"
          >
            Collect
          </button>
        ) : isApplied ? (
          <button
            type="button"
            onClick={() => onRemove(v)}
            className="shrink-0 px-3 py-2 text-sm border border-gray-300 text-gray-700 rounded hover:bg-gray-100"
          >
            Remove
          </button>
        ) : (
          <button
            type="button"
            disabled={!v.applicable}
            onClick={() => onApply(v)}
            className="shrink-0 px-3 py-2 text-sm bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-40"
          >
            Choose
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Choose vouchers"
        className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full min-w-0 relative"
      >
        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 z-10 bg-white rounded-full p-1 hover:bg-gray-100 transition"
        >
          <X className="w-5 h-5" />
        </button>
        <div className="p-6">
          <h3 className="text-lg font-semibold text-gray-900 mb-1">Choose vouchers</h3>
          <p className="text-sm text-gray-500 mb-4">
            One platform voucher and one voucher from each shop. Order value after tier
            discount: {formatPrice(amount)}
          </p>

          {loading ? (
            <div className="space-y-2">
              {[1, 2, 3].map(i => (
                <div key={i} className="h-16 bg-gray-100 rounded-xl animate-pulse" />
              ))}
            </div>
          ) : vouchers.length === 0 ? (
            <p className="text-sm text-gray-500 border border-dashed border-gray-200 rounded-xl px-4 py-5 bg-gray-50/60">
              No vouchers available for this cart.
            </p>
          ) : (
            <div className="space-y-5 max-h-96 overflow-y-auto pr-1">
              {toLevels(vouchers).map(({ shop, vouchers: list }) => {
                const title = shop ? shop.name : 'Platform'
                const Icon = shop ? Store : TicketPercent
                return (
                  <section key={shop?.id ?? 'platform'} aria-label={`${title} vouchers`}>
                    <h4 className="flex items-center gap-1.5 text-sm font-semibold text-gray-900 mb-2">
                      <Icon className="w-4 h-4 shrink-0" />
                      {title}
                      <span className="text-xs font-normal text-gray-500">
                        {shop ? 'for items of this shop' : 'for the whole order'}
                      </span>
                    </h4>
                    <div className="space-y-2">{list.map(renderVoucher)}</div>
                  </section>
                )
              })}
            </div>
          )}

          <div className="mt-4 flex items-center justify-between gap-3 border-t pt-4">
            <p className="text-sm text-gray-600">
              {applied.length > 0 ? (
                <>
                  {applied.length} voucher{applied.length > 1 ? 's' : ''}, you save{' '}
                  <span className="font-semibold text-green-700">{formatPrice(saved)}</span>
                </>
              ) : (
                'No voucher chosen'
              )}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="rounded-full bg-ink px-5 py-2 text-sm font-semibold text-white hover:bg-brand-800"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
