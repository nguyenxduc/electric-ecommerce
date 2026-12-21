import { useMemo, useState } from 'react'
import type { ProductVariant } from '../../types/product'
import { formatPrice } from '../../utils/formatMoney'

interface Props {
  variants: ProductVariant[]
  selectedId: number | null
  onSelect: (id: number | null) => void
}

// Vien manh, khong to nen (dong bo voi nut chon mau o trang san pham); lua chon
// het hang mo + gach ngang
const chipCls = (active: boolean, disabled = false) =>
  `px-3 py-2 rounded-lg border text-sm transition-colors ${
    active
      ? 'border-ink font-medium text-ink'
      : 'border-gray-200 text-gray-700 hover:border-gray-400'
  } ${disabled ? 'opacity-40 line-through' : ''}`

const VariantPicker = ({ variants, selectedId, onSelect }: Props) => {
  const keys = useMemo(
    () =>
      Array.from(
        new Set(variants.flatMap(v => Object.keys(v.attributes || {})))
      ),
    [variants]
  )
  const [picked, setPicked] = useState<Record<string, string>>({})
  const selectedVariant = variants.find(v => v.id === selectedId) ?? null

  // No attributes: plain list by name
  if (keys.length === 0) {
    return (
      <div>
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-ink">Variant</h3>
          {!selectedVariant && (
            <span className="rounded-full bg-sale-50 px-2.5 py-0.5 text-[11px] font-semibold text-sale-700">
              Select option
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {variants.map(v => (
            <button
              key={v.id}
              type="button"
              onClick={() => onSelect(v.id)}
              className={chipCls(v.id === selectedId, v.quantity <= 0)}
            >
              {v.name}
            </button>
          ))}
        </div>
        {selectedVariant && Number(selectedVariant.price_delta ?? 0) !== 0 && (
          <p className="mt-2 text-xs text-gray-500 price">
            {Number(selectedVariant.price_delta) > 0 ? '+' : ''}
            {formatPrice(Number(selectedVariant.price_delta))} vs base option
          </p>
        )}
      </div>
    )
  }

  const choose = (key: string, value: string) => {
    const next = { ...picked, [key]: value }
    setPicked(next)
    const match = variants.find(v =>
      keys.every(k => (v.attributes || {})[k] === next[k])
    )
    onSelect(match ? match.id : null)
  }

  const complete = keys.every(k => picked[k])
  const unavailable = complete && selectedId === null

  return (
    <div className="space-y-4">
      {keys.map(k => {
        const values = Array.from(
          new Set(variants.map(v => (v.attributes || {})[k]).filter(Boolean))
        )
        return (
          <div key={k}>
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-ink capitalize">{k}</h3>
              {!picked[k] && (
                <span className="rounded-full bg-sale-50 px-2.5 py-0.5 text-[11px] font-semibold text-sale-700">
                  Required
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {values.map(val => {
                // Kiem tra tat ca bien the co gia tri nay deu het hang hay khong
                const anyInStock = variants.some(
                  v => (v.attributes || {})[k] === val && v.quantity > 0
                )
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => choose(k, val)}
                    className={chipCls(picked[k] === val, !anyInStock)}
                  >
                    {val}
                  </button>
                )
              })}
            </div>
          </div>
        )
      })}
      {selectedVariant && Number(selectedVariant.price_delta ?? 0) !== 0 && (
        <p className="text-xs text-gray-500 price">
          Selected {selectedVariant.name}:{' '}
          <span className="font-semibold text-ink">
            {Number(selectedVariant.price_delta) > 0 ? '+' : ''}
            {formatPrice(Number(selectedVariant.price_delta))}
          </span>
        </p>
      )}
      {unavailable && (
        <p className="text-sm text-red-600">
          This combination is not available.
        </p>
      )}
    </div>
  )
}

export default VariantPicker
