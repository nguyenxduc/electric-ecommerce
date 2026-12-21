import { Link } from 'react-router-dom'
import { ArrowLeft, Compass } from 'lucide-react'

export default function NotFound() {
  return (
    <div className="section-wrap flex min-h-[65vh] items-center justify-center py-16">
      <div className="w-full max-w-md rounded-3xl bg-white p-8 sm:p-10 text-center ring-1 ring-gray-200/80">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-paper text-ink">
          <Compass className="h-6 w-6" aria-hidden="true" />
        </div>
        <p className="eyebrow mt-5">Error 404</p>
        <h1 className="mt-2 text-2xl sm:text-3xl font-extrabold tracking-tight text-ink">
          Page not found
        </h1>
        <p className="mt-2 text-sm text-gray-600">
          The page you&apos;re looking for may have moved or no longer exists.
        </p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <Link to="/" className="btn-primary">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to home
          </Link>
          <Link to="/collection/all" className="btn-secondary">
            Browse products
          </Link>
        </div>
      </div>
    </div>
  )
}
