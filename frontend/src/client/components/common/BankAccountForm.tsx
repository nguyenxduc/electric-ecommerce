import { useId, useState } from 'react'
import { useBanks } from '../../hooks/usePayment'

export type BankAccountInput = { bank_bin: string; bank_account_no: string; bank_account_name: string }
// bank_bin is null on accounts given before the bank list existed
export type BankAccount = Omit<BankAccountInput, 'bank_bin'> & { bank_bin: string | null; bank_name: string }

const FIELDS: { key: 'bank_account_no' | 'bank_account_name'; label: string; placeholder: string; maxLength: number }[] = [
  { key: 'bank_account_no', label: 'Account number', placeholder: '6 to 19 digits', maxLength: 30 },
  { key: 'bank_account_name', label: 'Account holder', placeholder: 'Name on the account', maxLength: 100 }
]
const INPUT = 'mt-1 w-full rounded border bg-white px-3 py-2 text-sm text-gray-900'

/** Where a buyer or a shop wants to receive money. */
export default function BankAccountForm({
  initial,
  submitLabel,
  pending,
  disabled,
  onSubmit
}: {
  initial?: Partial<Record<keyof BankAccountInput, string | null>> | null
  submitLabel: string
  pending: boolean
  disabled?: boolean
  onSubmit: (bank: BankAccountInput) => void
}) {
  const id = useId()
  const { data: banks, isError } = useBanks()
  const [bank, setBank] = useState<BankAccountInput>({
    bank_bin: initial?.bank_bin ?? '',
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
        <label htmlFor={`${id}-bank`} className="block text-sm text-gray-700">
          Bank
          <select
            id={`${id}-bank`}
            required
            className={INPUT}
            value={bank.bank_bin}
            onChange={e => setBank(b => ({ ...b, bank_bin: e.target.value }))}
          >
            <option value="">{banks ? 'Choose a bank' : isError ? 'Could not load the banks' : 'Loading...'}</option>
            {banks?.map(b => (
              <option key={b.bin} value={b.bin}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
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
              className={INPUT}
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
