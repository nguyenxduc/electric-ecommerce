import axiosClient from '../../lib/axios'

export type AiMessage = {
  id: string
  ai_chat_id: string
  role: 'user' | 'assistant'
  content: string
  created_at: string
}

export type AiChat = {
  id: string
  title: string | null
  thread_key: string
  updated_at: string
  created_at: string
  messages?: AiMessage[]
}

export type AiChatsResponse = {
  success: boolean
  data: {
    chats: AiChat[]
    pagination: {
      page: number
      limit: number
      total: number
      pages: number
    }
  }
}

export type AiMessagesResponse = {
  success: boolean
  data: {
    messages: AiMessage[]
    pagination: {
      page: number
      limit: number
      total: number
      pages: number
    }
  }
}

export type StreamAiCallbacks = {
  onMeta?: (payload: { userMessageId: number }) => void
  onToken?: (text: string) => void
  onReplace?: (text: string) => void
  onDone?: (payload: {
    aiMessageId: number
    reply: string
    timing?: { time_to_first_token_ms: number | null; total_ms: number }
  }) => void
}

export const fetchAiChats = async (): Promise<AiChatsResponse> => {
  const { data } = await axiosClient.get<AiChatsResponse>('/ai-assistant')
  return data
}

export const createAiChat = async (
  title?: string
): Promise<{ success: boolean; data: AiChat }> => {
  const { data } = await axiosClient.post<{ success: boolean; data: AiChat }>(
    '/ai-assistant',
    {
      title: title?.trim() || undefined
    }
  )
  return data
}

export const fetchAiMessages = async (
  chatId: string | number
): Promise<AiMessagesResponse> => {
  const { data } = await axiosClient.get<AiMessagesResponse>(
    `/ai-assistant/${chatId}/messages`
  )
  return data
}

export const sendAiMessage = async (
  chatId: string | number,
  content: string
) => {
  const { data } = await axiosClient.post<{
    success: boolean
    data: { userMessage: AiMessage; aiMessage: AiMessage; reply: string }
  }>(`/ai-assistant/${chatId}/messages`, { content })
  return data
}

// Doc luong SSE tu POST /ai-assistant/:chatId/messages/stream (cac su kien: meta, token, replace, done, error).
// Neu khong doc duoc ReadableStream thi tu dong roi ve endpoint blocking sendAiMessage.
export const streamAiMessage = async (
  chatId: string | number,
  content: string,
  callbacks: StreamAiCallbacks,
  signal?: AbortSignal
): Promise<void> => {
  const baseUrl = (import.meta.env.VITE_API_BASE_URL || '/api').replace(
    /\/+$/,
    ''
  )
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream'
  }
  try {
    const token = localStorage.getItem('accessToken')
    if (token) headers.Authorization = `Bearer ${token}`
    const sid = localStorage.getItem('analytics_session_id')
    if (sid) {
      headers['X-Session-Id'] = sid
      headers['X-Device-Id'] = sid
    }
  } catch {
    /* ignore */
  }

  const res = await fetch(`${baseUrl}/ai-assistant/${chatId}/messages/stream`, {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify({ content }),
    signal
  })

  if (!res.ok) {
    let errMsg = 'Failed to send message'
    try {
      const body = (await res.json()) as { error?: string; message?: string }
      errMsg = body.error || body.message || errMsg
    } catch {
      /* khong phai JSON */
    }
    throw new Error(errMsg)
  }

  if (!res.body) {
    // Du phong cho moi truong khong ho tro ReadableStream
    const fallback = await sendAiMessage(chatId, content)
    callbacks.onReplace?.(fallback.data.reply)
    callbacks.onDone?.({
      aiMessageId: Number(fallback.data.aiMessage.id),
      reply: fallback.data.reply
    })
    return
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  const processFrame = (rawFrame: string) => {
    const lines = rawFrame.split(/\r?\n/)
    let eventName = 'message'
    const dataLines: string[] = []
    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim()
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart())
      }
    }
    if (dataLines.length === 0) return
    const rawData = dataLines.join('\n')
    let parsed: Record<string, unknown>
    try {
      parsed = JSON.parse(rawData) as Record<string, unknown>
    } catch {
      return
    }

    switch (eventName) {
      case 'meta':
        callbacks.onMeta?.({
          userMessageId: Number(parsed.userMessageId)
        })
        break
      case 'token':
        if (typeof parsed.text === 'string' && parsed.text.length > 0) {
          callbacks.onToken?.(parsed.text)
        }
        break
      case 'replace':
        if (typeof parsed.text === 'string') {
          callbacks.onReplace?.(parsed.text)
        }
        break
      case 'done':
        callbacks.onDone?.({
          aiMessageId: Number(parsed.aiMessageId),
          reply: typeof parsed.reply === 'string' ? parsed.reply : '',
          timing: parsed.timing as
            | { time_to_first_token_ms: number | null; total_ms: number }
            | undefined
        })
        break
      case 'error':
        throw new Error(
          typeof parsed.message === 'string'
            ? parsed.message
            : 'Failed to send message'
        )
      default:
        break
    }
  }

  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const frames = buffer.split(/\r?\n\r?\n/)
    buffer = frames.pop() ?? ''
    for (const frame of frames) {
      if (frame.trim()) processFrame(frame)
    }
  }

  // Xu ly phan du con lai trong bo dem sau khi dong stream
  buffer += decoder.decode()
  if (buffer.trim()) {
    processFrame(buffer)
  }
}

export const deleteAiChat = async (chatId: string | number) => {
  const { data } = await axiosClient.delete<{
    success: boolean
    message: string
  }>(`/ai-assistant/${chatId}`)
  return data
}

export const submitAiFeedback = async (
  chatId: string | number,
  payload: {
    rating: number
    comment?: string
    ai_message_id?: string | number
  }
) => {
  const { data } = await axiosClient.post<{
    success: boolean
    message?: string
    data: unknown
  }>(`/ai-assistant/${chatId}/feedback`, payload)
  return data
}
