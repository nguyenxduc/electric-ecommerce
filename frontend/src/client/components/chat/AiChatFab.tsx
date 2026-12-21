import { Sparkles } from 'lucide-react'
import { useLocation } from 'react-router-dom'

type Props = {
  onClick: () => void
  hasSupportBelow?: boolean
}

export default function AiChatFab({ onClick, hasSupportBelow = true }: Props) {
  const { pathname } = useLocation()
  // Mobile: chi hien tren cac trang duyet hang de khong che nut Share/mua hang o man hinh nho
  const visibleOnMobile =
    pathname === '/' || /^\/(collection|shop)\//.test(pathname)
  const hideOnMobile = visibleOnMobile ? '' : 'max-lg:hidden '
  // Khi khong co nut Support ben duoi (khach chua dang nhap / admin) thi dat sat goc duoi
  const bottomPos = hasSupportBelow
    ? 'bottom-[82px] max-lg:[.has-bottom-bar_&]:bottom-40'
    : 'bottom-5 max-lg:[.has-bottom-bar_&]:bottom-24'
  return (
    <button
      type="button"
      onClick={onClick}
      title="AI Shopping Assistant"
      className={`${hideOnMobile}fixed ${bottomPos} right-5 z-40 inline-flex h-12 items-center gap-2 rounded-full bg-ink px-4 text-white shadow-[0_14px_34px_-10px_rgb(23_24_27/0.5)] ring-1 ring-white/15 hover:bg-brand-800`}
      aria-label="Open AI assistant"
    >
      <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="hidden sm:inline text-xs font-semibold tracking-wide">
        Ask AI
      </span>
    </button>
  )
}
