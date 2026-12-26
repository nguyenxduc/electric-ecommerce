import { MessageCircle, X } from 'lucide-react'
import AiChatComposer from './AiChatComposer'
import SupportChatMessageList, {
  type SupportMessagePreview
} from './SupportChatMessageList'
import type { Message } from '../../services/chatService'

type Props = {
  title: string
  buyerId?: string
  panelHeight: number
  onClose: () => void
  onResizeStart: (e: React.MouseEvent<HTMLDivElement>) => void
  messages: Message[]
  messagesLoading: boolean
  isSending: boolean
  hasChat: boolean
  onPreview: (preview: SupportMessagePreview) => void
  message: string
  onMessageChange: (v: string) => void
  onSend: () => void
}

export default function SupportChatPanel({
  title,
  buyerId,
  panelHeight,
  onClose,
  onResizeStart,
  messages,
  messagesLoading,
  isSending,
  hasChat,
  onPreview,
  message,
  onMessageChange,
  onSend
}: Props) {
  return (
    <div
      role="dialog"
      aria-label={title}
      className="fixed bottom-3 left-3 right-3 z-50 flex flex-col overflow-hidden rounded-2xl border border-gray-200/90 bg-white shadow-2xl sm:bottom-5 sm:left-auto sm:right-5 sm:w-[min(100vw-2rem,400px)]"
      style={{ height: `${panelHeight}px`, maxHeight: 'calc(100dvh - 32px)' }}
    >
      <div
        className="h-1.5 shrink-0 cursor-ns-resize bg-gray-100 hover:bg-brand-100"
        onMouseDown={onResizeStart}
        title="Drag to resize"
      />

      <header className="shrink-0 border-b border-gray-100 bg-white">
        <div className="flex h-11 items-center gap-2.5 px-3.5">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white">
            <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
          <p className="m-0 min-w-0 flex-1 truncate text-sm font-semibold leading-none text-ink">
            {title}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-gray-400 hover:bg-paper hover:text-ink"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col">
        <SupportChatMessageList
          messages={messages}
          isLoading={messagesLoading}
          isSending={isSending}
          title={title}
          buyerId={buyerId}
          onPreview={onPreview}
        />
        <AiChatComposer
          value={message}
          onChange={onMessageChange}
          onSend={onSend}
          isSending={isSending}
          hasChat={hasChat}
        />
      </div>
    </div>
  )
}
