import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { io } from 'socket.io-client'
import { useAuth } from './AuthContext'
import { getServerUrl } from '../utils/url'

const SocketContext = createContext({
  socket: null,
  isConnected: false
})

export function SocketProvider({ children }) {
  const { user, token, loading } = useAuth()
  const [socket, setSocket] = useState(null)
  const [isConnected, setIsConnected] = useState(false)

  useEffect(() => {
    if (loading || !user?.UserId || !token) {
      setSocket(null)
      setIsConnected(false)
      return undefined
    }

    const client = io(getServerUrl(), {
      path: '/socket.io/',
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      randomizationFactor: 0.5,
      timeout: 20000,
      withCredentials: true
    })

    const handleConnect = () => {
      setIsConnected(true)
      client.emit('user_online')
    }
    const handleDisconnect = () => setIsConnected(false)
    const handleConnectError = (error) => {
      setIsConnected(false)
      console.warn('Kết nối thời gian thực tạm thời gián đoạn:', error.message)
    }

    client.on('connect', handleConnect)
    client.on('disconnect', handleDisconnect)
    client.on('connect_error', handleConnectError)
    setSocket(client)

    return () => {
      client.off('connect', handleConnect)
      client.off('disconnect', handleDisconnect)
      client.off('connect_error', handleConnectError)
      client.disconnect()
      setIsConnected(false)
    }
  }, [loading, token, user?.UserId])

  const value = useMemo(() => ({ socket, isConnected }), [socket, isConnected])

  return (
    <SocketContext.Provider value={value}>
      {children}
    </SocketContext.Provider>
  )
}

export const useSocket = () => useContext(SocketContext)
