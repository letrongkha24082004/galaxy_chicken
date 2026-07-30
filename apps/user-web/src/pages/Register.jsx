import React, { useState, useRef, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Mail, Lock, User, Eye, EyeOff, Loader, AtSign, ArrowLeft, CheckCircle } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { API_CONFIG } from '../config/api'
import { authenticatedFetch as fetch } from '../utils/authenticatedFetch'
import './Auth.css'

function Register() {
  const [step, setStep] = useState(1) // 1: form, 2: OTP
  const [formData, setFormData] = useState({
    fullName: '',
    username: '',
    email: '',
    password: '',
    confirmPassword: ''
  })
  const [otp, setOtp] = useState(['', '', '', '', '', ''])
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [expiresIn, setExpiresIn] = useState(0)
  const [resendCooldown, setResendCooldown] = useState(0)
  const { authenticate } = useAuth()
  const navigate = useNavigate()
  const otpRefs = useRef([])

  // OTP expiry timer
  useEffect(() => {
    if (expiresIn > 0) {
      const timer = setTimeout(() => setExpiresIn(expiresIn - 1), 1000)
      return () => clearTimeout(timer)
    }
  }, [expiresIn])

  // Resend has a shorter cooldown than the OTP lifetime.
  useEffect(() => {
    if (resendCooldown > 0) {
      const timer = setTimeout(() => setResendCooldown(resendCooldown - 1), 1000)
      return () => clearTimeout(timer)
    }
  }, [resendCooldown])

  const handleChange = (e) => {
    const value = e.target.name === 'username'
      ? e.target.value.replace(/^@+/, '')
      : e.target.value
    setFormData({ ...formData, [e.target.name]: value })
  }

  const handleOtpChange = (index, value) => {
    if (value.length > 1) value = value[0]
    if (!/^\d*$/.test(value)) return

    const newOtp = [...otp]
    newOtp[index] = value
    setOtp(newOtp)

    // Auto focus next input
    if (value && index < 5) {
      otpRefs.current[index + 1]?.focus()
    }
  }

  const handleOtpKeyDown = (index, e) => {
    if (e.key === 'Backspace' && !otp[index] && index > 0) {
      otpRefs.current[index - 1]?.focus()
    }
  }

  const handleOtpPaste = (e) => {
    e.preventDefault()
    const pastedData = e.clipboardData.getData('text').slice(0, 6)
    if (!/^\d+$/.test(pastedData)) return
    
    const newOtp = [...otp]
    pastedData.split('').forEach((char, i) => {
      if (i < 6) newOtp[i] = char
    })
    setOtp(newOtp)
  }

  // Bước 1: Gửi OTP
  const handleSendOTP = async (e) => {
    e.preventDefault()
    setError('')
    const username = formData.username.trim().replace(/^@+/, '')

    if (formData.password !== formData.confirmPassword) {
      setError('Mật khẩu xác nhận không khớp')
      return
    }

    if (formData.password.length < 12 || !/[A-Za-z]/.test(formData.password) || !/\d/.test(formData.password)) {
      setError('Mật khẩu cần ít nhất 12 ký tự, gồm chữ và số')
      return
    }

    if (!/^[a-zA-Z0-9_.]{3,30}$/.test(username)) {
      setError('Tên người dùng gồm 3–30 ký tự: chữ, số, dấu chấm hoặc gạch dưới')
      return
    }

    if (username !== formData.username) {
      setFormData((current) => ({ ...current, username }))
    }

    setLoading(true)
    try {
      const res = await fetch(`${API_CONFIG.backend.baseUrl}/auth/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: formData.email,
          fullName: formData.fullName,
          username,
          password: formData.password
        })
      })

      const data = await res.json()
      
      if (res.ok && data.success) {
        setStep(2)
        setExpiresIn(data.expiresInSeconds || 300)
        setResendCooldown(data.resendAfterSeconds || 60)
        setOtp(['', '', '', '', '', ''])
      } else {
        setError(data.message)
      }
    } catch (err) {
      setError('Không thể kết nối server')
    }
    setLoading(false)
  }

  // Bước 2: Xác minh OTP
  const handleVerifyOTP = async (e) => {
    e.preventDefault()
    setError('')

    const otpCode = otp.join('')
    if (expiresIn <= 0) {
      setError('Mã xác minh đã hết hạn. Vui lòng gửi lại mã mới.')
      return
    }
    if (otpCode.length !== 6) {
      setError('Vui lòng nhập đủ 6 số')
      return
    }

    setLoading(true)
    try {
      const res = await fetch(`${API_CONFIG.backend.baseUrl}/auth/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: formData.email,
          otp: otpCode
        })
      })

      const data = await res.json()
      
      if (res.ok) {
        // Đăng nhập tự động
        authenticate(data.user, data.token)
        navigate('/')
      } else {
        setError(data.message)
      }
    } catch (err) {
      setError('Không thể kết nối server')
    }
    setLoading(false)
  }

  // Gửi lại OTP
  const handleResendOTP = async () => {
    if (resendCooldown > 0) return
    
    setLoading(true)
    try {
      const res = await fetch(`${API_CONFIG.backend.baseUrl}/auth/resend-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: formData.email })
      })

      const data = await res.json()
      
      if (res.ok && data.success) {
        setExpiresIn(data.expiresInSeconds || 300)
        setResendCooldown(data.resendAfterSeconds || 60)
        setOtp(['', '', '', '', '', ''])
        setError('')
      } else {
        setError(data.message)
      }
    } catch (err) {
      setError('Không thể kết nối server')
    }
    setLoading(false)
  }

  const formatTime = (seconds) => {
    const m = Math.floor(seconds / 60)
    const s = seconds % 60
    return `${m}:${s.toString().padStart(2, '0')}`
  }

  return (
    <div className="auth-page">
      <div className="auth-container">
        <div className="auth-logo">
          <div className="logo">
            <img src="/chicken.png" alt="Galaxy Chicken" className="logo-img" />
          </div>
          <h1>Galaxy Chicken</h1>
          <p>{step === 1 ? 'Tạo tài khoản để bắt đầu kết nối' : 'Xác minh email của bạn'}</p>
        </div>

        {step === 1 ? (
          <form className="auth-form" onSubmit={handleSendOTP}>
            <h2>Đăng ký</h2>
            
            {error && <div className="auth-error">{error}</div>}

            <div className="input-group">
              <User size={20} />
              <input
                type="text"
                name="fullName"
                placeholder="Họ và tên"
                value={formData.fullName}
                onChange={handleChange}
                required
              />
            </div>

            <div className="input-group">
              <AtSign size={20} />
              <input
                type="text"
                name="username"
                placeholder="Tên người dùng"
                value={formData.username}
                onChange={handleChange}
                required
              />
            </div>

            <div className="input-group">
              <Mail size={20} />
              <input
                type="email"
                name="email"
                placeholder="Email"
                value={formData.email}
                onChange={handleChange}
                required
              />
            </div>

            <div className="input-group">
              <Lock size={20} />
              <input
                type={showPassword ? 'text' : 'password'}
                name="password"
                placeholder="Mật khẩu"
                value={formData.password}
                onChange={handleChange}
                required
              />
              <button type="button" className="toggle-password" onClick={() => setShowPassword(!showPassword)}>
                {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </div>

            <div className="input-group">
              <Lock size={20} />
              <input
                type={showPassword ? 'text' : 'password'}
                name="confirmPassword"
                placeholder="Xác nhận mật khẩu"
                value={formData.confirmPassword}
                onChange={handleChange}
                required
              />
            </div>

            <button type="submit" className="auth-btn" disabled={loading}>
              {loading ? <Loader className="spinner" size={20} /> : 'Tiếp tục'}
            </button>

            <div className="auth-divider">
              <span>hoặc</span>
            </div>

            <Link to="/login" className="switch-auth-btn secondary">
              Đã có tài khoản? Đăng nhập
            </Link>
          </form>
        ) : (
          <form className="auth-form otp-form" onSubmit={handleVerifyOTP}>
            <button type="button" className="back-btn" onClick={() => setStep(1)}>
              <ArrowLeft size={20} /> Quay lại
            </button>

            <h2>Nhập mã xác minh</h2>
            <p className="otp-desc">
              Chúng tôi đã gửi mã 6 số đến<br/>
              <strong>{formData.email}</strong>
            </p>
            
            {error && <div className="auth-error">{error}</div>}

            <div className="otp-inputs" onPaste={handleOtpPaste}>
              {otp.map((digit, index) => (
                <input
                  key={index}
                  ref={el => otpRefs.current[index] = el}
                  type="text"
                  inputMode="numeric"
                  maxLength={1}
                  autoComplete={index === 0 ? 'one-time-code' : 'off'}
                  aria-label={`Chữ số OTP thứ ${index + 1}`}
                  value={digit}
                  onChange={(e) => handleOtpChange(index, e.target.value)}
                  onKeyDown={(e) => handleOtpKeyDown(index, e)}
                  className="otp-input"
                  autoFocus={index === 0}
                />
              ))}
            </div>

            {expiresIn > 0 && (
              <p className="otp-timer">
                Mã hết hạn sau: <strong>{formatTime(expiresIn)}</strong>
              </p>
            )}

            <button type="submit" className="auth-btn" disabled={loading || expiresIn <= 0 || otp.join('').length !== 6}>
              {loading ? <Loader className="spinner" size={20} /> : (
                <>
                  <CheckCircle size={20} /> Xác minh
                </>
              )}
            </button>

            <button 
              type="button" 
              className="resend-btn"
              onClick={handleResendOTP}
              disabled={resendCooldown > 0 || loading}
            >
              {resendCooldown > 0 ? `Gửi lại sau ${formatTime(resendCooldown)}` : 'Gửi lại mã'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}

export default Register
