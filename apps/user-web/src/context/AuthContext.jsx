import { createContext, useContext, useEffect, useState } from 'react'
import { API_CONFIG } from '../config/api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [token, setToken] = useState(false)
  const [loading, setLoading] = useState(true)
  const [sessionExpired, setSessionExpired] = useState(false)

  const authenticate = (authenticatedUser) => {
    setUser(authenticatedUser)
    setToken(true)
    setSessionExpired(false)
  }

  const fetchUser = async () => {
    try {
      const res = await fetch(`${API_CONFIG.backend.baseUrl}/users/me`, {
        credentials: 'include'
      })
      if (!res.ok) {
        setUser(null)
        setToken(false)
        return false
      }
      const data = await res.json()
      authenticate(data)
      return true
    } catch {
      setUser(null)
      setToken(false)
      return false
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void fetchUser()
  }, [])

  useEffect(() => {
    const handleSessionExpired = () => {
      setToken(false)
      setUser(null)
      setSessionExpired(true)
    }

    window.addEventListener('gc:session-expired', handleSessionExpired)
    return () => window.removeEventListener('gc:session-expired', handleSessionExpired)
  }, [])

  const login = async (email, password) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/auth/login`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    })
    const data = await res.json()
    if (res.ok) {
      authenticate(data.user)
      return { success: true }
    }
    return { success: false, message: data.message }
  }

  const logout = async () => {
    try {
      await fetch(`${API_CONFIG.backend.baseUrl}/auth/logout`, {
        method: 'POST',
        credentials: 'include'
      })
    } catch {
      // Local state must still be cleared when the network is unavailable.
    }
    setToken(false)
    setUser(null)
    setSessionExpired(false)
  }

  const updateUser = (newData) => {
    setUser((previous) => ({ ...previous, ...newData }))
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        sessionExpired,
        login,
        authenticate,
        logout,
        updateUser,
        refreshUser: fetchUser
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
