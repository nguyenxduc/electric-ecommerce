import { Sparkles } from 'lucide-react'
import { useLocation } from 'react-router-dom'

type Props = {
  onClick: () => void
}

export default function AiChatFab({ onClick }: Props) {
  const { pathname } = useLocation()
  // Mobile: hien tren cac trang duyet & xem san pham (da nhuong cho thanh mua hang qua .has-bottom-bar)
  const visibleOnMobile =
    pathname === '/' || /^\/(collection|shop|product)\//.test(pathname)
  const hideOnMobile = visibleOnMobile ? '' : 'max-lg:hidden '
  return (
    <button
      type="button"
      onClick={onClick}
      title="AI Shopping Assistant"
      className={`${hideOnMobile}fixed bottom-[86px] max-lg:[.has-bottom-bar_&]:bottom-40 right-5 z-[9998] inline-flex h-12 items-center gap-2 rounded-full bg-ink px-4 text-white shadow-[0_14px_34px_-10px_rgb(23_24_27/0.5)] ring-1 ring-white/15 hover:bg-brand-800`}
      aria-label="Open AI assistant"
    >
      <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="hidden sm:inline text-xs font-semibold tracking-wide">
        Ask AI
      </span>
    </button>
  )
}
