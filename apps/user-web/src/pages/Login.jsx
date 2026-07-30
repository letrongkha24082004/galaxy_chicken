import React, { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Mail, Lock, Eye, EyeOff, Loader } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import './Auth.css'

function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const expiredMessage = location.state?.sessionExpired
    ? 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
    : ''

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setLoading(true)

    const result = await login(email, password)
    if (result.success) {
      navigate('/')
    } else {
      setError(result.message || 'Đăng nhập thất bại')
    }
    setLoading(false)
  }

  return (
    <div className="auth-page">
      <div className="auth-container">
        <div className="auth-logo">
          <div className="logo">
            <img src="/chicken.png" alt="Galaxy Chicken" className="logo-img" />
          </div>
          <h1>Galaxy Chicken</h1>
          <p>Kết nối với bạn bè và thế giới xung quanh</p>
        </div>

        <form className="auth-form" onSubmit={handleSubmit}>
          <h2>Đăng nhập</h2>
          
          {(error || expiredMessage) && (
            <div className="auth-error" role="alert">{error || expiredMessage}</div>
          )}

          <div className="input-group">
            <Mail size={20} />
            <input
              type="email"
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          <div className="input-group">
            <Lock size={20} />
            <input
              type={showPassword ? 'text' : 'password'}
              placeholder="Mật khẩu"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <button type="button" className="toggle-password" onClick={() => setShowPassword(!showPassword)}>
              {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
            </button>
          </div>

          <Link to="/forgot-password" className="forgot-link">Quên mật khẩu?</Link>

          <button type="submit" className="auth-btn" disabled={loading}>
            {loading ? <Loader className="spinner" size={20} /> : 'Đăng nhập'}
          </button>

          <div className="auth-divider">
            <span>hoặc</span>
          </div>

          <Link to="/register" className="switch-auth-btn">
            Tạo tài khoản mới
          </Link>
        </form>
      </div>
    </div>
  )
}

export default Login
