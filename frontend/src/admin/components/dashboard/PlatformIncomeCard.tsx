import { Link } from 'react-router-dom'
import type { DashboardStats } from '../../services/dashboardService'
import { formatPrice } from '../../../client/utils/formatMoney'
import { ratePercent } from '../../utils/rate'

const signed = (amount: number) => (amount < 0 ? `-${formatPrice(-amount)}` : formatPrice(amount))
const spent = (amount: number) => signed(-amount || 0)

// What the platform earns from the shops, and what its own vouchers cost it
export default function PlatformIncomeCard({ income }: { income: NonNullable<DashboardStats['platform']> }) {
  const { pending } = income
  const figures = [
    { label: 'Fees from shops', value: formatPrice(income.fees), hint: `${income.count} delivered orders` },
    { label: 'Platform vouchers', value: spent(income.vouchers), hint: 'Discounts paid by the platform' },
    {
      label: 'Platform profit',
      value: signed(income.profit),
      hint: 'Fees minus vouchers',
      tone: income.profit < 0 ? 'text-red-600' : 'text-green-700'
    }
  ]

  return (
    <section aria-label="Platform income" className="bg-white rounded border">
      <div className="p-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b">
        <div>
          <h2 className="font-semibold">Platform income</h2>
          <div className="text-xs text-gray-400">All time, delivered orders</div>
        </div>
        <Link to="/admin/settings" className="text-sm text-blue-600">
          Fee for new orders: {ratePercent(income.rate)}
        </Link>
      </div>
      <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-4">
        {figures.map(f => (
          <div key={f.label} className="min-w-0">
            <dt className="text-sm text-gray-500">{f.label}</dt>
            <dd className={`mt-1 text-2xl font-semibold whitespace-nowrap ${f.tone ?? ''}`}>{f.value}</dd>
            <dd className="mt-1 text-xs text-gray-400">{f.hint}</dd>
          </div>
        ))}
      </dl>
      {pending.count > 0 && (
        <p className="px-4 py-3 border-t text-sm text-gray-500">
          On the way: {pending.count} orders, fees {formatPrice(pending.fees)}, vouchers {spent(pending.vouchers)}
        </p>
      )}
    </section>
  )
}
