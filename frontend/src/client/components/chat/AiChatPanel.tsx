import { useState } from 'react'
import { ChevronDown, Plus, Sparkles, Trash2, X } from 'lucide-react'
import AiChatMessageList from './AiChatMessageList'
import AiChatComposer from './AiChatComposer'
import type { AiChat, MessagePreview, RenderableMessage } from './aiChatTypes'

type Props = {
  panelHeight: number
  onClose: () => void
  onResizeStart: (e: React.MouseEvent<HTMLDivElement>) => void
  chats: AiChat[]
  selectedChatId?: string | number
  onSelectChat: (chatId: string) => void
  onNewChat: () => void
  onDeleteChat: (chatId: string) => void
  creatingChat?: boolean
  messages: RenderableMessage[]
  messagesLoading: boolean
  isSending: boolean
  ratedMap: Record<string, number>
  onRated: (id: string, stars: number) => void
  onPreview: (preview: MessagePreview) => void
  message: string
  onMessageChange: (v: string) => void
  onSend: () => void
  onQuickPrompt: (text: string) => void
}

export default function AiChatPanel({
  panelHeight,
  onClose,
  onResizeStart,
  chats,
  selectedChatId,
  onSelectChat,
  onNewChat,
  onDeleteChat,
  creatingChat = false,
  messages,
  messagesLoading,
  isSending,
  ratedMap,
  onRated,
  onPreview,
  message,
  onMessageChange,
  onSend,
  onQuickPrompt
}: Props) {
  const [historyOpen, setHistoryOpen] = useState(false)
  const heightStyle = {
    height: `${panelHeight}px`,
    maxHeight: 'calc(100dvh - 32px)'
  }

  return (
    <div
      className="fixed z-[9999] flex flex-col overflow-hidden rounded-2xl border border-gray-200/90 bg-white shadow-2xl bottom-3 left-3 right-3 sm:bottom-5 sm:left-auto sm:right-5 sm:w-[min(100vw-2rem,400px)]"
      style={heightStyle}
    >
      <div
        className="h-1.5 shrink-0 cursor-ns-resize bg-gray-100 hover:bg-brand-100"
        onMouseDown={onResizeStart}
        title="Drag to resize"
      />

      <header className="relative shrink-0 border-b border-gray-100 bg-white">
        <div className="flex h-12 items-center gap-2 px-3">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink text-white">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            {chats.length > 1 ? (
              <button
                type="button"
                onClick={() => setHistoryOpen(v => !v)}
                aria-expanded={historyOpen}
                className="flex max-w-full items-center gap-1 rounded-md px-1 py-0.5 text-left hover:bg-paper"
              >
                <span className="truncate text-sm font-semibold leading-tight text-ink">
                  AI Assistant
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 shrink-0 text-gray-500 transition-transform ${
                    historyOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
            ) : (
              <p className="m-0 truncate text-sm font-semibold leading-tight text-ink">
                AI Assistant
              </p>
            )}
            <p className="m-0 truncate text-[11px] leading-tight text-gray-500">
              Live prices, stock &amp; specs
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setHistoryOpen(false)
              onNewChat()
            }}
            disabled={creatingChat || isSending}
            title="New conversation"
            aria-label="New conversation"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-gray-500 hover:bg-paper hover:text-ink disabled:opacity-40"
          >
            <Plus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-gray-400 hover:bg-paper hover:text-ink"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Danh sach hoi thoai cu khi nguoi dung co tu 2 thread tro len */}
        {historyOpen && chats.length > 1 && (
          <div className="absolute left-3 right-3 top-12 z-20 max-h-56 overflow-y-auto rounded-xl bg-white p-1.5 shadow-lg ring-1 ring-gray-200">
            {chats.map((chat, idx) => {
              const active = String(chat.id) === String(selectedChatId)
              const label =
                chat.title && chat.title !== 'AI Assistant'
                  ? chat.title
                  : `Conversation ${chats.length - idx}`
              return (
                <div
                  key={chat.id}
                  className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs ${
                    active ? 'bg-paper font-semibold text-ink' : 'text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectChat(String(chat.id))
                      setHistoryOpen(false)
                    }}
                    className="min-w-0 flex-1 truncate text-left"
                  >
                    {label}
                  </button>
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation()
                      onDeleteChat(String(chat.id))
                    }}
                    disabled={isSending}
                    aria-label={`Delete ${label}`}
                    className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </header>

      <div className="flex min-h-0 flex-1 flex-col">
        <AiChatMessageList
          messages={messages}
          isLoading={messagesLoading}
          isSending={isSending}
          selectedChatId={selectedChatId}
          ratedMap={ratedMap}
          onRated={onRated}
          onPreview={onPreview}
          onQuickPrompt={onQuickPrompt}
        />
        <AiChatComposer
          value={message}
          onChange={onMessageChange}
          onSend={onSend}
          isSending={isSending}
          hasChat={!!selectedChatId}
        />
      </div>
    </div>
  )
}
