import React, { useState, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { 
  User, LogOut, Camera, ChevronRight, Lock, Eye, EyeOff, Loader,
  MapPin, Briefcase, GraduationCap, Phone, Calendar, Users, Mail, X, Check, Key,
  Bell
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { usersAPI, uploadAPI } from '../services/api'
import { getServerUrl } from '../config/api'
import { settingsAPI } from '../services/settingsAPI'
import useAccessibleDialog from '../hooks/useAccessibleDialog'
import './Settings.css'

function Settings() {
  const navigate = useNavigate()
  const { user, logout, refreshUser } = useAuth()
  const [activeSection, setActiveSection] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [step, setStep] = useState(1)
  const [showPassword, setShowPassword] = useState(false)
  const avatarInputRef = useRef(null)

  // Form states
  const [profileData, setProfileData] = useState({})
  const [passwordData, setPasswordData] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' })
  const [emailData, setEmailData] = useState({ password: '', oldOtp: '', newEmail: '', newOtp: '' })
  const [phoneData, setPhoneData] = useState({ phone: '' })
  const [preferences, setPreferences] = useState({
    notifyLikes: true,
    notifyComments: true,
    notifyFriendRequests: true,
    notifyMessages: true,
    emailNotifications: true,
    showOnlineStatus: true,
    allowMessagesFrom: 'everyone'
  })

  const resetState = () => {
    setError('')
    setSuccess('')
    setStep(1)
    setLoading(false)
  }

  const openSection = (section) => {
    resetState()
    setActiveSection(section)
    
    if (section === 'profile') {
      setProfileData({
        fullName: user?.FullName || '',
        bio: user?.Bio || '',
        location: user?.Location || '',
        workplace: user?.Workplace || '',
        education: user?.Education || '',
        dateOfBirth: user?.DateOfBirth?.split('T')[0] || '',
        gender: user?.Gender || ''
      })
    }
    if (section === 'phone') setPhoneData({ phone: user?.Phone || '' })
    if (section === 'password') setPasswordData({ currentPassword: '', newPassword: '', confirmPassword: '' })
    if (section === 'email') setEmailData({ password: '', oldOtp: '', newEmail: '', newOtp: '' })
    if (section === 'preferences') {
      setLoading(true)
      settingsAPI.get()
        .then((result) => setPreferences((current) => ({
          ...current,
          ...result.settings
        })))
        .catch((loadError) => setError(loadError.message))
        .finally(() => setLoading(false))
    }
  }

  const closeSection = () => {
    setActiveSection(null)
    resetState()
  }
  const dialogRef = useAccessibleDialog(Boolean(activeSection), closeSection)

  // Handlers
  const handleLogout = async () => {
    if (window.confirm('Bạn có chắc muốn đăng xuất?')) {
      await logout()
      navigate('/login')
    }
  }

  const handleAvatarChange = async (e) => {
    const file = e.target.files[0]
    if (!file?.type.startsWith('image/')) return
    
    setLoading(true)
    try {
      const upload = await uploadAPI.uploadFile(file)
      if (upload.success) {
        await usersAPI.updateAvatar(upload.file.FileName)
        await refreshUser()
        setSuccess('Cập nhật ảnh thành công!')
      }
    } catch {
      setError('Lỗi cập nhật ảnh')
    }
    setLoading(false)
    e.target.value = ''
  }

  const handleSaveProfile = async () => {
    setLoading(true)
    setError('')
    try {
      await usersAPI.updateProfile(profileData)
      await refreshUser()
      setSuccess('Cập nhật thành công!')
      setTimeout(closeSection, 1500)
    } catch {
      setError('Lỗi cập nhật')
    }
    setLoading(false)
  }

  const handleSavePhone = async () => {
    if (phoneData.phone && !/^[0-9]{10,11}$/.test(phoneData.phone.replace(/\s/g, ''))) {
      setError('SĐT không hợp lệ (10-11 số)')
      return
    }
    setLoading(true)
    try {
      await usersAPI.updateContact({ phone: phoneData.phone })
      await refreshUser()
      setSuccess('Cập nhật thành công!')
      setTimeout(closeSection, 1500)
    } catch {
      setError('Lỗi cập nhật')
    }
    setLoading(false)
  }

  const handleSavePreferences = async () => {
    setLoading(true)
    setError('')
    try {
      const result = await settingsAPI.update(preferences)
      setPreferences((current) => ({ ...current, ...result.settings }))
      setSuccess('Đã lưu cài đặt riêng tư và thông báo!')
      setTimeout(closeSection, 1200)
    } catch (saveError) {
      setError(saveError.message || 'Không thể lưu cài đặt')
    }
    setLoading(false)
  }

  // Đổi mật khẩu (đơn giản - không cần OTP)
  const handlePasswordSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setLoading(true)

    try {
      if (!passwordData.currentPassword || !passwordData.newPassword) {
        setError('Nhập đầy đủ thông tin')
        setLoading(false)
        return
      }
      if (passwordData.newPassword !== passwordData.confirmPassword) {
        setError('Mật khẩu xác nhận không khớp')
        setLoading(false)
        return
      }
      if (passwordData.newPassword.length < 12 ||
          !/[A-Za-z]/.test(passwordData.newPassword) ||
          !/\d/.test(passwordData.newPassword)) {
        setError('Mật khẩu cần ít nhất 12 ký tự, gồm chữ và số')
        setLoading(false)
        return
      }
      
      const res = await usersAPI.changePassword(passwordData.currentPassword, passwordData.newPassword)
      if (res.success) {
        setSuccess('Đổi mật khẩu thành công!')
        setTimeout(closeSection, 1500)
      } else {
        setError(res.message || 'Lỗi đổi mật khẩu')
      }
    } catch {
      setError('Lỗi server')
    }
    setLoading(false)
  }

  // Đổi email (4 bước)
  const handleEmailSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setLoading(true)

    try {
      if (step === 1) {
        // Bước 1: Xác minh mật khẩu, gửi OTP đến email cũ
        if (!emailData.password) {
          setError('Nhập mật khẩu')
          setLoading(false)
          return
        }
        const res = await usersAPI.verifyPasswordForEmail(emailData.password)
        if (res.success) {
          setStep(2)
          setSuccess('Đã gửi mã OTP đến email hiện tại')
        } else {
          setError(res.message || 'Lỗi')
        }
      } else if (step === 2) {
        // Bước 2: Xác minh OTP email cũ
        if (!emailData.oldOtp) {
          setError('Nhập mã OTP')
          setLoading(false)
          return
        }
        const res = await usersAPI.verifyOldEmailOTP(emailData.oldOtp)
        if (res.success) {
          setStep(3)
          setSuccess('Xác minh thành công. Nhập email mới.')
        } else {
          setError(res.message || 'Mã không đúng')
        }
      } else if (step === 3) {
        // Bước 3: Gửi OTP đến email mới
        if (!emailData.newEmail) {
          setError('Nhập email mới')
          setLoading(false)
          return
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailData.newEmail)) {
          setError('Email không hợp lệ')
          setLoading(false)
          return
        }
        const res = await usersAPI.sendNewEmailOTP(emailData.newEmail)
        if (res.success) {
          setStep(4)
          setSuccess('Đã gửi mã OTP đến email mới')
        } else {
          setError(res.message || 'Lỗi')
        }
      } else {
        // Bước 4: Xác minh OTP email mới
        if (!emailData.newOtp) {
          setError('Nhập mã OTP')
          setLoading(false)
          return
        }
        const res = await usersAPI.verifyNewEmailOTP(emailData.newOtp)
        if (res.success) {
          await refreshUser()
          setSuccess('Đổi email thành công!')
          setTimeout(closeSection, 1500)
        } else {
          setError(res.message || 'Mã không đúng')
        }
      }
    } catch {
      setError('Lỗi server')
    }
    setLoading(false)
  }

  const getAvatarUrl = () => {
    if (user?.Avatar && user.Avatar !== 'default-avatar.png') {
      return `${getServerUrl()}/uploads/images/${user.Avatar}`
    }
    return `https://api.dicebear.com/7.x/avataaars/svg?seed=${user?.UserId}`
  }

  return (
    <div className="settings-page">
      <input type="file" ref={avatarInputRef} onChange={handleAvatarChange} accept="image/*" hidden />

      {/* Profile Card */}
      <div className="settings-profile-card">
        <div className="profile-avatar-section">
          <div className="profile-avatar-wrapper">
            <img src={getAvatarUrl()} alt={user?.FullName} />
            <button className="change-avatar-btn" onClick={() => avatarInputRef.current?.click()} disabled={loading}>
              {loading ? <Loader size={18} className="spinner" /> : <Camera size={18} />}
            </button>
          </div>
        </div>
        <div className="profile-info-section">
          <h2>{user?.FullName}</h2>
          <p className="profile-email">{user?.Email}</p>
        </div>
        <button className="view-profile-btn" onClick={() => navigate('/profile/me')}>
          <User size={18} /> Xem trang cá nhân <ChevronRight size={18} />
        </button>
      </div>

      {success && <div className="settings-success">{success}</div>}
      {error && <div className="settings-error">{error}</div>}

      {/* Settings List */}
      <div className="settings-section">
        <h3>Cài đặt tài khoản</h3>
        <div className="settings-list">
          <button className="settings-item" onClick={() => openSection('profile')}>
            <User size={20} />
            <div className="settings-item-info">
              <span>Thông tin cá nhân</span>
              <p>Tên, bio, nơi làm việc, học vấn</p>
            </div>
            <ChevronRight size={18} />
          </button>
          <button className="settings-item" onClick={() => openSection('phone')}>
            <Phone size={20} />
            <div className="settings-item-info">
              <span>Số điện thoại</span>
              <p>{user?.Phone || 'Chưa cập nhật'}</p>
            </div>
            <ChevronRight size={18} />
          </button>
          <button className="settings-item" onClick={() => openSection('email')}>
            <Mail size={20} />
            <div className="settings-item-info">
              <span>Đổi email</span>
              <p>{user?.Email}</p>
            </div>
            <ChevronRight size={18} />
          </button>
          <button className="settings-item" onClick={() => openSection('password')}>
            <Lock size={20} />
            <div className="settings-item-info">
              <span>Đổi mật khẩu</span>
              <p>Cập nhật mật khẩu</p>
            </div>
            <ChevronRight size={18} />
          </button>
          <button className="settings-item" onClick={() => openSection('preferences')}>
            <Bell size={20} />
            <div className="settings-item-info">
              <span>Riêng tư và thông báo</span>
              <p>Trạng thái online, tin nhắn và thông báo</p>
            </div>
            <ChevronRight size={18} />
          </button>
        </div>
      </div>

      <button className="logout-btn" onClick={handleLogout}>
        <LogOut size={20} /> Đăng xuất
      </button>

      {/* Profile Modal */}
      {activeSection === 'profile' && (
        <div className="modal-overlay" onClick={closeSection}>
          <div ref={dialogRef} className="modal-content modal-large" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Thông tin cá nhân" tabIndex={-1}>
            <div className="modal-header">
              <h3>Thông tin cá nhân</h3>
              <button className="close-modal-btn" onClick={closeSection} aria-label="Đóng thông tin cá nhân"><X size={22} aria-hidden="true" /></button>
            </div>
            <div className="modal-body">
              <div className="form-row">
                <div className="form-group">
                  <label><User size={16} /> Họ và tên</label>
                  <input value={profileData.fullName} onChange={e => setProfileData({...profileData, fullName: e.target.value})} />
                </div>
              </div>
              <div className="form-group">
                <label>Tiểu sử</label>
                <textarea value={profileData.bio} onChange={e => setProfileData({...profileData, bio: e.target.value})} rows={3} />
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label><Briefcase size={16} /> Nơi làm việc</label>
                  <input value={profileData.workplace} onChange={e => setProfileData({...profileData, workplace: e.target.value})} />
                </div>
                <div className="form-group">
                  <label><GraduationCap size={16} /> Học vấn</label>
                  <input value={profileData.education} onChange={e => setProfileData({...profileData, education: e.target.value})} />
                </div>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label><MapPin size={16} /> Nơi sống</label>
                  <input value={profileData.location} onChange={e => setProfileData({...profileData, location: e.target.value})} />
                </div>
                <div className="form-group">
                  <label><Calendar size={16} /> Ngày sinh</label>
                  <input type="date" value={profileData.dateOfBirth} onChange={e => setProfileData({...profileData, dateOfBirth: e.target.value})} />
                </div>
              </div>
              <div className="form-group">
                <label><Users size={16} /> Giới tính</label>
                <select value={profileData.gender} onChange={e => setProfileData({...profileData, gender: e.target.value})}>
                  <option value="">Chọn</option>
                  <option value="male">Nam</option>
                  <option value="female">Nữ</option>
                  <option value="other">Khác</option>
                </select>
              </div>
            </div>
            <div className="modal-actions">
              <button className="cancel-btn" onClick={closeSection}>Hủy</button>
              <button className="save-btn" onClick={handleSaveProfile} disabled={loading}>
                {loading ? <Loader size={18} className="spinner" /> : <><Check size={18} /> Lưu</>}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Phone Modal */}
      {activeSection === 'phone' && (
        <div className="modal-overlay" onClick={closeSection}>
          <div ref={dialogRef} className="modal-content" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Số điện thoại" tabIndex={-1}>
            <div className="modal-header">
              <h3>Số điện thoại</h3>
              <button className="close-modal-btn" onClick={closeSection} aria-label="Đóng số điện thoại"><X size={22} aria-hidden="true" /></button>
            </div>
            <div className="modal-body">
              <div className="form-group">
                <label><Phone size={16} /> Số điện thoại</label>
                <input value={phoneData.phone} onChange={e => setPhoneData({phone: e.target.value})} placeholder="0123456789" />
              </div>
            </div>
            <div className="modal-actions">
              <button className="cancel-btn" onClick={closeSection}>Hủy</button>
              <button className="save-btn" onClick={handleSavePhone} disabled={loading}>
                {loading ? <Loader size={18} className="spinner" /> : <><Check size={18} /> Lưu</>}
              </button>
            </div>
          </div>
        </div>
      )}

      {activeSection === 'preferences' && (
        <div className="modal-overlay" onClick={closeSection}>
          <div ref={dialogRef} className="modal-content" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Riêng tư và thông báo" tabIndex={-1}>
            <div className="modal-header">
              <h3><Bell size={20} /> Riêng tư và thông báo</h3>
              <button className="close-modal-btn" onClick={closeSection} aria-label="Đóng cài đặt"><X size={22} aria-hidden="true" /></button>
            </div>
            <div className="modal-body">
              {[
                ['notifyLikes', 'Thông báo lượt thích'],
                ['notifyComments', 'Thông báo bình luận'],
                ['notifyFriendRequests', 'Thông báo kết bạn'],
                ['notifyMessages', 'Thông báo tin nhắn'],
                ['emailNotifications', 'Thông báo qua email'],
                ['showOnlineStatus', 'Hiển thị trạng thái online']
              ].map(([field, label]) => (
                <label className="preference-row" key={field}>
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(preferences[field])}
                    onChange={event => setPreferences({
                      ...preferences,
                      [field]: event.target.checked
                    })}
                  />
                </label>
              ))}
              <div className="form-group">
                <label>Ai có thể nhắn tin cho bạn</label>
                <select
                  value={preferences.allowMessagesFrom}
                  onChange={event => setPreferences({
                    ...preferences,
                    allowMessagesFrom: event.target.value
                  })}
                >
                  <option value="everyone">Mọi người</option>
                  <option value="friends">Chỉ bạn bè</option>
                  <option value="none">Không ai</option>
                </select>
              </div>
            </div>
            <div className="modal-actions">
              <button className="cancel-btn" onClick={closeSection}>Hủy</button>
              <button className="save-btn" onClick={handleSavePreferences} disabled={loading}>
                {loading ? <Loader size={18} className="spinner" /> : <><Check size={18} /> Lưu</>}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Password Modal - Đơn giản không OTP */}
      {activeSection === 'password' && (
        <div className="modal-overlay" onClick={closeSection}>
          <div ref={dialogRef} className="modal-content" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Đổi mật khẩu" tabIndex={-1}>
            <div className="modal-header">
              <h3><Key size={20} /> Đổi mật khẩu</h3>
              <button className="close-modal-btn" onClick={closeSection} aria-label="Đóng đổi mật khẩu"><X size={22} aria-hidden="true" /></button>
            </div>
            {error && <div className="modal-error">{error}</div>}
            {success && <div className="modal-success">{success}</div>}
            <form onSubmit={handlePasswordSubmit}>
              <div className="modal-body">
                <div className="form-group">
                  <label>Mật khẩu hiện tại</label>
                  <div className="password-input">
                    <input type={showPassword ? 'text' : 'password'} value={passwordData.currentPassword} 
                      onChange={e => setPasswordData({...passwordData, currentPassword: e.target.value})} />
                    <button type="button" onClick={() => setShowPassword(!showPassword)}>
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </div>
                <div className="form-group">
                  <label>Mật khẩu mới</label>
                  <input type="password" value={passwordData.newPassword} 
                    onChange={e => setPasswordData({...passwordData, newPassword: e.target.value})} />
                </div>
                <div className="form-group">
                  <label>Xác nhận mật khẩu mới</label>
                  <input type="password" value={passwordData.confirmPassword} 
                    onChange={e => setPasswordData({...passwordData, confirmPassword: e.target.value})} />
                </div>
              </div>
              <div className="modal-actions">
                <button type="button" className="cancel-btn" onClick={closeSection}>Hủy</button>
                <button type="submit" className="save-btn" disabled={loading}>
                  {loading ? <Loader size={18} className="spinner" /> : 'Đổi mật khẩu'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Email Modal (4 bước) */}
      {activeSection === 'email' && (
        <div className="modal-overlay" onClick={closeSection}>
          <div ref={dialogRef} className="modal-content" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Đổi email" tabIndex={-1}>
            <div className="modal-header">
              <h3><Mail size={20} /> Đổi email</h3>
              <button className="close-modal-btn" onClick={closeSection} aria-label="Đóng đổi email"><X size={22} aria-hidden="true" /></button>
            </div>
            {error && <div className="modal-error">{error}</div>}
            {success && <div className="modal-success">{success}</div>}
            <form onSubmit={handleEmailSubmit}>
              <div className="modal-body">
                <p className="current-email-info">Email hiện tại: <strong>{user?.Email}</strong></p>
                
                {/* Bước 1: Nhập mật khẩu */}
                {step === 1 && (
                  <>
                    <p className="modal-desc">Nhập mật khẩu để xác minh. Mã OTP sẽ gửi đến email hiện tại.</p>
                    <div className="form-group">
                      <label>Mật khẩu</label>
                      <div className="password-input">
                        <input type={showPassword ? 'text' : 'password'} value={emailData.password} 
                          onChange={e => setEmailData({...emailData, password: e.target.value})} />
                        <button type="button" onClick={() => setShowPassword(!showPassword)}>
                          {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                        </button>
                      </div>
                    </div>
                  </>
                )}

                {/* Bước 2: Xác minh OTP email cũ */}
                {step === 2 && (
                  <>
                    <p className="modal-desc">Nhập mã OTP đã gửi đến <strong>{user?.Email}</strong></p>
                    <div className="form-group">
                      <label>Mã OTP</label>
                      <input value={emailData.oldOtp} onChange={e => setEmailData({...emailData, oldOtp: e.target.value})} 
                        placeholder="6 số" maxLength={6} />
                    </div>
                  </>
                )}

                {/* Bước 3: Nhập email mới */}
                {step === 3 && (
                  <>
                    <p className="modal-desc">Nhập email mới. Mã OTP sẽ gửi đến email mới để xác nhận.</p>
                    <div className="form-group">
                      <label>Email mới</label>
                      <input type="email" value={emailData.newEmail} 
                        onChange={e => setEmailData({...emailData, newEmail: e.target.value})} 
                        placeholder="example@gmail.com" />
                    </div>
                  </>
                )}

                {/* Bước 4: Xác minh OTP email mới */}
                {step === 4 && (
                  <>
                    <p className="modal-desc">Nhập mã OTP đã gửi đến <strong>{emailData.newEmail}</strong></p>
                    <div className="form-group">
                      <label>Mã OTP</label>
                      <input value={emailData.newOtp} onChange={e => setEmailData({...emailData, newOtp: e.target.value})} 
                        placeholder="6 số" maxLength={6} />
                    </div>
                  </>
                )}

                {/* Progress indicator */}
                <div className="step-indicator">
                  <span className={step >= 1 ? 'active' : ''}>1</span>
                  <span className={step >= 2 ? 'active' : ''}>2</span>
                  <span className={step >= 3 ? 'active' : ''}>3</span>
                  <span className={step >= 4 ? 'active' : ''}>4</span>
                </div>
              </div>
              <div className="modal-actions">
                <button type="button" className="cancel-btn" onClick={closeSection}>Hủy</button>
                <button type="submit" className="save-btn" disabled={loading}>
                  {loading ? <Loader size={18} className="spinner" /> : (
                    step === 1 ? 'Gửi OTP' : 
                    step === 2 ? 'Xác nhận' : 
                    step === 3 ? 'Gửi OTP' : 'Đổi email'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

export default Settings
