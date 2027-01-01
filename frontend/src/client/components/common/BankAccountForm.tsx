import { useId, useState } from 'react'

export type BankAccount = { bank_name: string; bank_account_no: string; bank_account_name: string }

const FIELDS: { key: keyof BankAccount; label: string; placeholder: string; maxLength: number }[] = [
  { key: 'bank_name', label: 'Bank', placeholder: 'e.g. Vietcombank', maxLength: 100 },
  { key: 'bank_account_no', label: 'Account number', placeholder: '6 to 20 digits', maxLength: 30 },
  { key: 'bank_account_name', label: 'Account holder', placeholder: 'Name on the account', maxLength: 100 }
]

/** Where a buyer or a shop wants to receive money. */
export default function BankAccountForm({
  initial,
  submitLabel,
  pending,
  disabled,
  onSubmit
}: {
  initial?: Partial<Record<keyof BankAccount, string | null>> | null
  submitLabel: string
  pending: boolean
  disabled?: boolean
  onSubmit: (bank: BankAccount) => void
}) {
  const id = useId()
  const [bank, setBank] = useState<BankAccount>({
    bank_name: initial?.bank_name ?? '',
    bank_account_no: initial?.bank_account_no ?? '',
    bank_account_name: initial?.bank_account_name ?? ''
  })
  return (
    <form
      className="space-y-3"
      onSubmit={e => {
        e.preventDefault()
        onSubmit(bank)
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        {FIELDS.map(f => (
          <label key={f.key} htmlFor={`${id}-${f.key}`} className="block text-sm text-gray-700">
            {f.label}
            <input
              id={`${id}-${f.key}`}
              required
              minLength={f.key === 'bank_account_no' ? 6 : 2}
              maxLength={f.maxLength}
              inputMode={f.key === 'bank_account_no' ? 'numeric' : undefined}
              autoComplete="off"
              placeholder={f.placeholder}
              className="mt-1 w-full rounded border bg-white px-3 py-2 text-sm text-gray-900"
              value={bank[f.key]}
              onChange={e => setBank(b => ({ ...b, [f.key]: e.target.value }))}
            />
          </label>
        ))}
      </div>
      <button
        type="submit"
        disabled={pending || disabled}
        className="rounded bg-gray-900 px-4 py-2 text-sm text-white disabled:opacity-50"
      >
        {pending ? 'Sending...' : submitLabel}
      </button>
    </form>
  )
}
