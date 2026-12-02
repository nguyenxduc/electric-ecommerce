import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle, RotateCcw } from 'lucide-react'

type Props = {
  children: ReactNode
}

type State = {
  hasError: boolean
}

// Chan loi render khong de trang bi trang tinh; cho nguoi dung tai lai hoac ve trang chu
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false }

  static getDerivedStateFromError(): State {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Unhandled render error:', error, info)
  }

  render() {
    if (!this.state.hasError) return this.props.children

    return (
      <div className="flex min-h-screen items-center justify-center bg-paper px-4 py-16">
        <div className="w-full max-w-md rounded-3xl bg-white p-8 text-center ring-1 ring-gray-200/80 shadow-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-sale-50 text-sale-600">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-xl font-bold text-ink">
            Something went wrong
          </h1>
          <p className="mt-2 text-sm text-gray-600">
            An unexpected error interrupted this page. Try reloading or return to the homepage.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-primary"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Reload page
            </button>
            <a href="/" className="btn-secondary">
              Go home
            </a>
          </div>
        </div>
      </div>
    )
  }
}
