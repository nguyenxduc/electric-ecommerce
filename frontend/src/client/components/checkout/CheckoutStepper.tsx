import { Link } from 'react-router-dom'
import { Check, CheckCircle2, ShoppingCart, Truck } from 'lucide-react'

type Step = 1 | 2 | 3

const STEPS = [
  { id: 1 as Step, label: 'Cart', Icon: ShoppingCart, to: '/cart' },
  { id: 2 as Step, label: 'Checkout', Icon: Truck, to: '/checkout' },
  { id: 3 as Step, label: 'Complete', Icon: CheckCircle2, to: null }
]

// Thanh tien trinh dung chung cho Cart va Checkout de khong bi nhay layout giua cac buoc
export default function CheckoutStepper({ current }: { current: Step }) {
  return (
    <div className="border-b border-gray-200/80 bg-white">
      <div className="section-wrap py-5 sm:py-6">
        <ol
          aria-label="Checkout progress"
          className="mx-auto flex max-w-lg items-center justify-between"
        >
          {STEPS.map((step, index) => {
            const isCompleted = current > step.id
            const isCurrent = current === step.id
            const Icon = isCompleted ? Check : step.Icon

            const badge = (
              <span
                className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                  isCurrent
                    ? 'bg-ink text-white shadow-sm'
                    : isCompleted
                      ? 'bg-brand-600 text-white'
                      : 'bg-gray-100 text-gray-400 ring-1 ring-gray-200'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
            )

            const label = (
              <span
                className={`mt-2 text-xs sm:text-sm font-medium ${
                  isCurrent
                    ? 'text-ink font-semibold'
                    : isCompleted
                      ? 'text-brand-700'
                      : 'text-gray-400'
                }`}
              >
                {step.label}
              </span>
            )

            return (
              <li
                key={step.id}
                className="flex flex-1 items-center last:flex-none"
                aria-current={isCurrent ? 'step' : undefined}
              >
                {isCompleted && step.to ? (
                  <Link
                    to={step.to}
                    className="group flex flex-col items-center focus-visible:outline-none"
                  >
                    {badge}
                    <span className="mt-2 text-xs sm:text-sm font-medium text-brand-700 group-hover:underline">
                      {step.label}
                    </span>
                  </Link>
                ) : (
                  <div className="flex flex-col items-center">
                    {badge}
                    {label}
                  </div>
                )}

                {index < STEPS.length - 1 && (
                  <div
                    className={`mx-3 sm:mx-5 -mt-6 h-0.5 flex-1 rounded-full transition-colors ${
                      current > step.id ? 'bg-brand-600' : 'bg-gray-200'
                    }`}
                    aria-hidden="true"
                  />
                )}
              </li>
            )
          })}
        </ol>
      </div>
    </div>
  )
}
