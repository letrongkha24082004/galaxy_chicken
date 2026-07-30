import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { Mail, ArrowLeft, Loader, CheckCircle, KeyRound, Lock } from 'lucide-react'
import { API_CONFIG } from '../config/api'
import { authenticatedFetch as fetch } from '../utils/authenticatedFetch'
import './Auth.css'

function ForgotPassword() {
  const [step, setStep] = useState('email')
  const [email, setEmail] = useState('')
  const [otp, setOtp] = useState('')
  const [resetToken, setResetToken] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const request = async (path, body) => {
    const response = await fetch(`${API_CONFIG.backend.baseUrl}/auth/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(data.message || 'Có lỗi xảy ra')
    return data
  }

  const handleEmail = async (event) => {
    event.preventDefault()
    setError('')
    setLoading(true)
    try {
      await request('forgot-password', { email })
      setStep('otp')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const handleOtp = async (event) => {
    event.preventDefault()
    if (!/^\d{6}$/.test(otp)) {
      setError('Mã xác minh phải gồm 6 chữ số')
      return
    }
    setError('')
    setLoading(true)
    try {
      const data = await request('verify-reset-otp', { email, otp })
      setResetToken(data.resetToken)
      setStep('password')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const handlePassword = async (event) => {
    event.preventDefault()
    if (password.length < 12 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      setError('Mật khẩu cần ít nhất 12 ký tự, gồm chữ và số')
      return
    }
    if (password !== confirmPassword) {
      setError('Mật khẩu xác nhận không khớp')
      return
    }
    setError('')
    setLoading(true)
    try {
      await request('reset-password', { resetToken, newPassword: password })
      setStep('done')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const content = {
    email: {
      title: 'Quên mật khẩu',
      description: 'Nhập email để nhận mã xác minh đặt lại mật khẩu.',
      handler: handleEmail,
      field: (
        <div className="input-group">
          <Mail size={20} />
          <input
            type="email"
            placeholder="Email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            required
          />
        </div>
      ),
      button: 'Gửi mã xác minh'
    },
    otp: {
      title: 'Nhập mã xác minh',
      description: `Mã gồm 6 chữ số đã được gửi đến ${email}.`,
      handler: handleOtp,
      field: (
        <div className="input-group">
          <KeyRound size={20} />
          <input
            type="text"
            inputMode="numeric"
            maxLength={6}
            placeholder="Mã xác minh"
            value={otp}
            onChange={(event) => setOtp(event.target.value.replace(/\D/g, ''))}
            autoComplete="one-time-code"
            required
          />
        </div>
      ),
      button: 'Xác minh'
    },
    password: {
      title: 'Tạo mật khẩu mới',
      description: 'Mật khẩu mới phải có ít nhất 6 ký tự.',
      handler: handlePassword,
      field: (
        <>
          <div className="input-group">
            <Lock size={20} />
            <input
              type="password"
              placeholder="Mật khẩu mới"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="new-password"
              required
            />
          </div>
          <div className="input-group">
            <Lock size={20} />
            <input
              type="password"
              placeholder="Xác nhận mật khẩu"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              autoComplete="new-password"
              required
            />
          </div>
        </>
      ),
      button: 'Đặt lại mật khẩu'
    }
  }

  const current = content[step]

  return (
    <div className="auth-page">
      <div className="auth-container">
        <div className="auth-logo">
          <div className="logo">
            <img src="/chicken.png" alt="Galaxy Chicken" className="logo-img" />
          </div>
          <h1>Galaxy Chicken</h1>
        </div>

        <div className="auth-form">
          {step === 'done' ? (
            <div className="success-message">
              <CheckCircle size={60} color="#22c55e" />
              <h2>Đổi mật khẩu thành công</h2>
              <p>Bạn có thể đăng nhập bằng mật khẩu mới.</p>
              <Link to="/login" className="auth-btn" style={{ marginTop: '20px' }}>
                Đăng nhập
              </Link>
            </div>
          ) : (
            <>
              <h2>{current.title}</h2>
              <p style={{ color: 'var(--text-gray)', marginBottom: '20px', textAlign: 'center' }}>
                {current.description}
              </p>
              {error && <div className="auth-error">{error}</div>}
              <form onSubmit={current.handler}>
                {current.field}
                <button type="submit" className="auth-btn" disabled={loading}>
                  {loading ? <Loader className="spinner" size={20} /> : current.button}
                </button>
              </form>
              <Link to="/login" className="switch-auth-btn secondary" style={{ marginTop: '20px' }}>
                <ArrowLeft size={18} style={{ marginRight: '8px', verticalAlign: 'middle' }} />
                Quay lại đăng nhập
              </Link>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default ForgotPassword
