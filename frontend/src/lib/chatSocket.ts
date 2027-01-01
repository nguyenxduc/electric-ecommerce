import { io, type Socket } from 'socket.io-client'

const RECONNECT_MS = 1000

/**
 * Chat socket of the signed-in user. The server closes it when the account changes (new password,
 * other role); socket.io does not reconnect by itself then, so it is opened again with the token
 * stored by that time. A token that is no longer valid is refused and the socket stays closed.
 */
export const openChatSocket = (): { socket: Socket; close: () => void } => {
  const apiUrl = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000'
  const socket = io(apiUrl.replace('/api', ''), {
    auth: cb => cb({ token: localStorage.getItem('accessToken') }),
    transports: ['websocket', 'polling']
  })
  let timer: ReturnType<typeof setTimeout> | undefined
  socket.on('disconnect', reason => {
    if (reason === 'io server disconnect') timer = setTimeout(() => socket.connect(), RECONNECT_MS)
  })
  return {
    socket,
    close: () => {
      clearTimeout(timer)
      socket.close()
    }
  }
}
