import { createContext, useContext, useEffect, useState } from 'react'
import api from '../services/api'

const AuthContext = createContext(null)

export const AuthProvider = ({ children }) => {
  const [admin, setAdmin] = useState(null)
  const [loading, setLoading] = useState(true)

  const fetchAdmin = async () => {
    try {
      const response = await api.get('/admin/auth/me')
      setAdmin(response.data.admin)
    } catch {
      setAdmin(null)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void fetchAdmin()
  }, [])

  const login = async (email, password) => {
    const response = await api.post('/admin/auth/login', { email, password })
    setAdmin(response.data.admin)
    return response.data.admin
  }

  const logout = async () => {
    try {
      await api.post('/admin/auth/logout')
    } finally {
      setAdmin(null)
    }
  }

  return (
    <AuthContext.Provider value={{ admin, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
