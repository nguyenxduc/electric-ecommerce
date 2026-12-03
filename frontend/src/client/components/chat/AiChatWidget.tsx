import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Sparkles, X } from 'lucide-react'
import { toast } from 'sonner'
import { useValidateToken } from '../../hooks/useAuth'
import { openLoginModal } from '../../utils/loginModal'
import {
  useAiChats,
  useAiMessages,
  useCreateAiChat,
  useDeleteAiChat
} from '../../hooks/useAiAssistant'
import { streamAiMessage } from '../../services/aiAssistantService'
import AiChatFab from './AiChatFab'
import AiChatPanel from './AiChatPanel'
import AiChatPreviewModal from './AiChatPreviewModal'
import type {
  MessagePreview,
  OptimisticUserMessage,
  RenderableMessage,
  StreamingAssistantMessage
} from './aiChatTypes'

function AiChatGuestWidget() {
  const [open, setOpen] = useState(false)

  if (!open) {
    return <AiChatFab onClick={() => setOpen(true)} hasSupportBelow={false} />
  }

  return (
    <div
      role="dialog"
      aria-label="AI Shopping Assistant"
      className="fixed bottom-4 left-4 right-4 sm:bottom-5 sm:left-auto sm:right-5 sm:w-[360px] z-50 overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-gray-200/90"
    >
      <header className="flex items-center gap-2.5 border-b border-gray-100 px-4 py-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink text-white">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
        <p className="m-0 flex-1 text-sm font-semibold text-ink">
          AI Shopping Assistant
        </p>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Close"
          className="flex h-7 w-7 items-center justify-center rounded-full text-gray-400 hover:bg-paper hover:text-ink"
        >
          <X className="h-4 w-4" />
        </button>
      </header>
      <div className="p-5">
        <p className="text-sm font-semibold text-ink">
          Need help picking the right tech?
        </p>
        <p className="mt-1.5 text-xs leading-relaxed text-gray-600">
          Sign in to ask about real-time prices, stock availability, specs, or
          get tailored product recommendations.
        </p>
        <button
          type="button"
          onClick={() => {
            setOpen(false)
            openLoginModal()
          }}
          className="btn-primary mt-4 w-full"
        >
          Log in to start chatting
        </button>
      </div>
    </div>
  )
}

const AiChatWidget = () => {
  const { data: userData } = useValidateToken()
  const hasToken = !!localStorage.getItem('accessToken')

  if (!hasToken || !userData?.user) return <AiChatGuestWidget />

  return <AiChatWidgetInner isAdmin={userData.user.role === 'admin'} />
}

function AiChatWidgetInner({ isAdmin = false }: { isAdmin?: boolean }) {
  const qc = useQueryClient()
  const [isOpen, setIsOpen] = useState(false)
  const [message, setMessage] = useState('')
  const [panelHeight, setPanelHeight] = useState(600)
  const [previewText, setPreviewText] = useState<MessagePreview | null>(null)
  const [optimisticMessages, setOptimisticMessages] = useState<
    OptimisticUserMessage[]
  >([])
  const [streamingReply, setStreamingReply] =
    useState<StreamingAssistantMessage | null>(null)
  const [isStreaming, setIsStreaming] = useState(false)
  const [activeChatId, setActiveChatId] = useState<string | undefined>(undefined)
  const [autoCreated, setAutoCreated] = useState(false)
  const [ratedMap, setRatedMap] = useState<Record<string, number>>({})
  const abortRef = useRef<AbortController | null>(null)

  const { data: chatsData, isLoading: chatsLoading } = useAiChats(isOpen)
  const chats = useMemo(() => {
    const list = chatsData?.data?.chats || []
    return [...list].sort(
      (a, b) =>
        new Date(b.updated_at || 0).getTime() -
        new Date(a.updated_at || 0).getTime()
    )
  }, [chatsData])

  const selectedChatId = useMemo(() => {
    if (
      activeChatId &&
      chats.some(c => String(c.id) === String(activeChatId))
    ) {
      return activeChatId
    }
    return chats[0]?.id ? String(chats[0].id) : undefined
  }, [chats, activeChatId])

  const { data: messagesData, isLoading: messagesLoading } = useAiMessages(
    selectedChatId,
    { pausePoll: isStreaming }
  )
  const messages = useMemo(
    () => messagesData?.data?.messages || [],
    [messagesData]
  )
  const normalizeText = (value: string) => value.trim().toLowerCase()

  const activeOptimisticMessages = optimisticMessages.filter(
    m => String(m.chatId) === String(selectedChatId)
  )
  const activeStreaming =
    streamingReply &&
    String(streamingReply.chatId) === String(selectedChatId) &&
    streamingReply.content.length > 0
      ? [streamingReply]
      : []

  const renderedMessages: RenderableMessage[] = [
    ...messages,
    ...activeOptimisticMessages,
    ...activeStreaming
  ]

  const createChatMutation = useCreateAiChat()
  const deleteChatMutation = useDeleteAiChat()

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
    }
  }, [])

  useEffect(() => {
    if (
      !selectedChatId ||
      optimisticMessages.length === 0 ||
      messages.length === 0
    )
      return
    setOptimisticMessages(prev => {
      const next = prev.filter(opt => {
        if (String(opt.chatId) !== String(selectedChatId)) return true
        const matched = messages.some(m => {
          if (m.role !== 'user') return false
          if (
            normalizeText(String(m.content || '')) !==
            normalizeText(opt.content)
          )
            return false
          const serverTs = new Date(m.created_at).getTime()
          const optTs = new Date(opt.created_at).getTime()
          return Number.isFinite(serverTs) && Number.isFinite(optTs)
            ? serverTs >= optTs - 2000
            : true
        })
        return !matched
      })
      // Giu nguyen tham chieu khi khong bo dong nao: mang moi lam effect chay lai vo han
      return next.length === prev.length ? prev : next
    })
  }, [messages, optimisticMessages, selectedChatId])

  useEffect(() => {
    if (
      isOpen &&
      !chatsLoading &&
      chats.length === 0 &&
      !autoCreated &&
      !createChatMutation.isPending
    ) {
      createChatMutation
        .mutateAsync('AI Assistant')
        .then(res => {
          setAutoCreated(true)
          if (res?.data?.id) setActiveChatId(String(res.data.id))
        })
        .catch(err => {
          toast.error(
            err?.response?.data?.error || 'Failed to create conversation'
          )
        })
    }
  }, [isOpen, chatsLoading, chats.length, autoCreated, createChatMutation])

  const handleNewChat = async () => {
    if (createChatMutation.isPending || isStreaming) return
    try {
      const res = await createChatMutation.mutateAsync('AI Assistant')
      if (res?.data?.id) {
        setActiveChatId(String(res.data.id))
      }
    } catch {
      toast.error('Failed to start a new conversation')
    }
  }

  const handleDeleteChat = async (chatId: string) => {
    if (deleteChatMutation.isPending || isStreaming) return
    try {
      await deleteChatMutation.mutateAsync(chatId)
      if (String(activeChatId) === String(chatId)) {
        setActiveChatId(undefined)
      }
      toast.success('Conversation deleted')
    } catch {
      toast.error('Failed to delete conversation')
    }
  }

  const sendPayload = async (payload: string) => {
    if (!payload.trim() || !selectedChatId || isStreaming) return
    const trimmed = payload.trim()
    const chatId = String(selectedChatId)
    const tempId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const streamId = `stream-${Date.now()}`

    flushSync(() => {
      setOptimisticMessages(prev => [
        ...prev,
        {
          id: tempId,
          role: 'user',
          chatId,
          content: trimmed,
          created_at: new Date().toISOString(),
          _optimistic: true
        }
      ])
      setStreamingReply({
        id: streamId,
        role: 'assistant',
        chatId,
        content: '',
        created_at: new Date().toISOString(),
        _streaming: true
      })
      setIsStreaming(true)
      setMessage('')
    })

    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    try {
      await streamAiMessage(
        chatId,
        trimmed,
        {
          onToken: piece => {
            setStreamingReply(prev =>
              prev && prev.id === streamId
                ? { ...prev, content: prev.content + piece }
                : prev
            )
          },
          onReplace: text => {
            setStreamingReply(prev =>
              prev && prev.id === streamId ? { ...prev, content: text } : prev
            )
          }
        },
        controller.signal
      )

      // Tai lai danh sach tin nhan da luu trong DB truoc khi go bo bong bong stream de tranh nhay
      await qc.invalidateQueries({ queryKey: ['ai-chat-messages', chatId] })
      await qc.invalidateQueries({ queryKey: ['ai-chats'] })
    } catch (error: unknown) {
      if ((error as { name?: string })?.name === 'AbortError') return
      setOptimisticMessages(prev => prev.filter(m => m.id !== tempId))
      setMessage(trimmed)
      toast.error(
        error instanceof Error && error.message
          ? error.message
          : 'Failed to send message'
      )
    } finally {
      setStreamingReply(null)
      setIsStreaming(false)
    }
  }

  const handleSend = () => sendPayload(message)

  const handleQuickPrompt = (text: string) => {
    setMessage(text)
    sendPayload(text)
  }

  const startResize = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault()
    const startY = e.clientY
    const startHeight = panelHeight
    const onMove = (moveEvent: MouseEvent) => {
      const delta = startY - moveEvent.clientY
      const next = Math.min(850, Math.max(420, startHeight + delta))
      setPanelHeight(next)
    }
    const onUp = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  return (
    <>
      {!isOpen && (
        <AiChatFab
          onClick={() => setIsOpen(true)}
          hasSupportBelow={!isAdmin}
        />
      )}

      {isOpen && (
        <AiChatPanel
          panelHeight={panelHeight}
          onClose={() => setIsOpen(false)}
          onResizeStart={startResize}
          chats={chats}
          selectedChatId={selectedChatId}
          onSelectChat={id => {
            abortRef.current?.abort()
            setStreamingReply(null)
            setIsStreaming(false)
            setActiveChatId(id)
          }}
          onNewChat={handleNewChat}
          onDeleteChat={handleDeleteChat}
          creatingChat={createChatMutation.isPending}
          messages={renderedMessages}
          messagesLoading={messagesLoading || chatsLoading}
          isSending={isStreaming}
          ratedMap={ratedMap}
          onRated={(id, stars) =>
            setRatedMap(prev => ({ ...prev, [id]: stars }))
          }
          onPreview={setPreviewText}
          message={message}
          onMessageChange={setMessage}
          onSend={handleSend}
          onQuickPrompt={handleQuickPrompt}
        />
      )}

      {previewText && (
        <AiChatPreviewModal
          preview={previewText}
          onClose={() => setPreviewText(null)}
        />
      )}
    </>
  )
}

export default AiChatWidget
