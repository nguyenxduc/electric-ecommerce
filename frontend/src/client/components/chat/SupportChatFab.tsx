import { MessageCircle } from 'lucide-react'
import { useLocation } from 'react-router-dom'

type Props = {
  onClick: () => void
  unreadCount?: number
}

export default function SupportChatFab({ onClick, unreadCount = 0 }: Props) {
  const { pathname } = useLocation()
  // Mobile: an o cac trang gio/checkout/profile de khong che nut hanh dong
  const browsing = pathname === '/' || /^\/(collection|shop)\//.test(pathname)
  const hideOnMobile = browsing ? '' : 'max-lg:hidden '
  return (
    <button
      type="button"
      onClick={onClick}
      title="Customer Support"
      className={`${hideOnMobile}fixed bottom-5 max-lg:[.has-bottom-bar_&]:bottom-24 right-5 z-[9998] inline-flex h-12 items-center gap-2 rounded-full bg-white px-4 text-ink shadow-[0_14px_34px_-12px_rgb(23_24_27/0.25)] ring-1 ring-gray-200/90 hover:ring-ink`}
      aria-label="Open customer support"
    >
      <MessageCircle className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
      <span className="hidden sm:inline text-xs font-semibold">Support</span>
      {unreadCount > 0 && (
        <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-sale-600 px-1 text-[10px] font-bold text-white ring-2 ring-paper">
          {unreadCount > 9 ? '9+' : unreadCount}
        </span>
      )}
    </button>
  )
}
