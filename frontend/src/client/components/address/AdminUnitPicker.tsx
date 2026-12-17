import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { useProvinces, useWards } from '../../hooks/useLocations'
import type { AdminUnit } from '../../services/locationService'
import { foldVietnamese } from '../../utils/vnText'
import { EMPTY_ADMIN, matchAdminUnit, type AdminValue } from './adminUnit'

// Chi ve toi da bay nhieu dong; go them de loc
const MAX_OPTIONS = 50

type FieldProps = { label: string; id: string; error?: string; children: ReactNode }

const DefaultField = ({ label, id, error, children }: FieldProps) => (
  <div>
    <label htmlFor={id} className="block text-sm font-medium text-gray-700 mb-1">
      {label}
    </label>
    {children}
    {error && <span className="block text-xs text-red-600 mt-1">{error}</span>}
  </div>
)

type ComboboxProps = {
  id: string
  label: string
  units: AdminUnit[]
  selected: string
  onSelect: (u: AdminUnit) => void
  disabled?: boolean
  loading?: boolean
  placeholder: string
  className: string
  invalid: boolean
}

// O combobox theo mau ARIA: go de loc (khong dau), chon bang chuot hoac ↑↓ + Enter.
// Roi o ma chua chon -> hien lai gia tri da chon truoc do.
function AdminCombobox({
  id,
  label,
  units,
  selected,
  onSelect,
  disabled,
  loading,
  placeholder,
  className,
  invalid
}: ComboboxProps) {
  const [query, setQuery] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const listId = `${id}-listbox`
  const optionId = (i: number) => `${id}-option-${i}`

  const folded = useMemo(() => units.map(u => ({ u, key: foldVietnamese(u.name) })), [units])
  const { options, more } = useMemo(() => {
    const q = foldVietnamese(query ?? '')
    const hits = q ? folded.filter(f => f.key.includes(q)).map(f => f.u) : units
    return { options: hits.slice(0, MAX_OPTIONS), more: hits.length > MAX_OPTIONS }
  }, [folded, units, query])

  useEffect(() => {
    if (open) document.getElementById(optionId(active))?.scrollIntoView({ block: 'nearest' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, open])

  const close = () => {
    setOpen(false)
    setQuery(null)
  }
  const pick = (u: AdminUnit) => {
    onSelect(u)
    close()
  }
  const openList = () => {
    if (disabled) return
    setOpen(true)
    setActive(Math.max(0, options.findIndex(u => u.name === selected)))
  }

  return (
    <div className="relative">
      <input
        id={id}
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && options[active] ? optionId(active) : undefined}
        aria-invalid={invalid || undefined}
        autoComplete="off"
        disabled={disabled}
        placeholder={loading ? 'Loading...' : placeholder}
        className={`${className} pr-9 disabled:bg-gray-50 disabled:cursor-not-allowed`}
        value={query ?? selected}
        onFocus={openList}
        onClick={() => !open && openList()}
        onBlur={close}
        onChange={e => {
          setQuery(e.target.value)
          setOpen(true)
          setActive(0)
        }}
        onKeyDown={e => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            if (!open) return openList()
            const step = e.key === 'ArrowDown' ? 1 : -1
            setActive(a => Math.min(Math.max(a + step, 0), Math.max(options.length - 1, 0)))
          } else if (e.key === 'Enter') {
            // Khong de Enter gui form khi dang chon trong danh sach
            if (open) {
              e.preventDefault()
              if (options[active]) pick(options[active])
            }
          } else if (e.key === 'Escape' && open) {
            e.preventDefault()
            close()
          }
        }}
      />
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label={label}
          className="absolute left-0 right-0 z-30 mt-1 max-h-64 overflow-y-auto rounded-lg border border-gray-200 bg-white py-1 shadow-lg"
        >
          {options.map((u, i) => (
            <li
              key={u.code}
              id={optionId(i)}
              role="option"
              aria-selected={u.name === selected}
              // mousedown giu focus o input (khong blur -> khong mat lua chon);
              // preventDefault o click de <label> boc ngoai khong kich hoat lai input
              onMouseDown={e => e.preventDefault()}
              onClick={e => {
                e.preventDefault()
                pick(u)
              }}
              onMouseEnter={() => setActive(i)}
              className={`cursor-pointer px-3 py-2 text-sm ${i === active ? 'bg-blue-50 text-blue-700' : 'text-gray-800'} ${
                u.name === selected ? 'font-medium' : ''
              }`}
            >
              {u.name}
            </li>
          ))}
          {!options.length && (
            <li role="presentation" className="px-3 py-2 text-sm text-gray-500">
              {loading ? 'Loading...' : 'No matches'}
            </li>
          )}
          {more && (
            <li role="presentation" className="px-3 py-1.5 text-xs text-gray-400">
              Type to narrow down the list
            </li>
          )}
        </ul>
      )}
    </div>
  )
}

type Props = {
  value: AdminValue
  // source 'auto' = tu khop dia chi cu luc mo form (nguoi dung chua dong vao)
  onChange: (v: AdminValue, source: 'user' | 'auto') => void
  error?: { province?: string; ward?: string }
  idPrefix: string
  // Lop cua o nhap theo form chua no (moi form mot kieu)
  inputClassName: (error?: string) => string
  // Boc nhan + loi theo kieu cua form; mac dinh nhan tren, loi duoi
  renderField?: (p: FieldProps) => ReactNode
}

// Hai o Tinh / Thanh pho -> Phuong / Xa (danh muc 2 cap). Tra ve 2 phan tu
// lien nhau de form cha tu dat vao luoi cua minh. Doi tinh thi xoa phuong.
export default function AdminUnitPicker({
  value,
  onChange,
  error,
  idPrefix,
  inputClassName,
  renderField = p => <DefaultField {...p} />
}: Props) {
  const provincesQuery = useProvinces()
  const wardsQuery = useWards(value.province_code)
  const provinces = provincesQuery.data ?? []
  const wards = wardsQuery.data ?? []

  // Dia chi cu chi co ten: thu khop voi danh muc, khong khop thi de trong de chon lai
  useEffect(() => {
    if (value.province_code || !value.province.trim() || !provincesQuery.isSuccess) return
    const m = matchAdminUnit(provinces, value.province)
    onChange(m ? { ...value, province_code: m.code, province: m.name, ward_code: null } : EMPTY_ADMIN, 'auto')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provincesQuery.isSuccess, value.province_code, value.province])

  useEffect(() => {
    if (!value.province_code || value.ward_code || !value.ward.trim() || !wardsQuery.isSuccess) return
    const m = matchAdminUnit(wards, value.ward)
    onChange({ ...value, ward_code: m?.code ?? null, ward: m?.name ?? '' }, 'auto')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wardsQuery.isSuccess, wardsQuery.data, value.province_code, value.ward_code, value.ward])

  const provinceId = `${idPrefix}-province`
  const wardId = `${idPrefix}-ward`
  return (
    <>
      {renderField({
        label: 'Province / City',
        id: provinceId,
        error: error?.province,
        children: (
          <AdminCombobox
            id={provinceId}
            label="Province / City"
            units={provinces}
            selected={value.province}
            loading={provincesQuery.isLoading}
            placeholder="Search province / city"
            className={inputClassName(error?.province)}
            invalid={!!error?.province}
            onSelect={u => {
              if (u.code === value.province_code) return
              onChange({ province_code: u.code, province: u.name, ward_code: null, ward: '' }, 'user')
            }}
          />
        )
      })}
      {renderField({
        label: 'Ward / Commune',
        id: wardId,
        error: error?.ward,
        children: (
          <AdminCombobox
            id={wardId}
            label="Ward / Commune"
            units={wards}
            selected={value.ward}
            disabled={!value.province_code}
            loading={wardsQuery.isLoading}
            placeholder={value.province_code ? 'Search ward / commune' : 'Select a province first'}
            className={inputClassName(error?.ward)}
            invalid={!!error?.ward}
            onSelect={u => onChange({ ...value, ward_code: u.code, ward: u.name }, 'user')}
          />
        )
      })}
    </>
  )
}
