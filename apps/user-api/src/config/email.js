const nodemailer = require('nodemailer')
const crypto = require('crypto')
const { getEnv } = require('./env')

let transporter
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const getTransporter = () => {
  if (transporter) return transporter
  const { email } = getEnv()
  if (!EMAIL_PATTERN.test(email.user) || !email.password) {
    throw new Error('Email service chưa được cấu hình')
  }

  transporter = nodemailer.createTransport({
    service: 'gmail',
    pool: true,
    maxConnections: 3,
    maxMessages: 50,
    connectionTimeout: email.connectionTimeoutMs,
    greetingTimeout: email.connectionTimeoutMs,
    socketTimeout: email.socketTimeoutMs,
    auth: {
      user: email.user,
      pass: email.password
    }
  })
  return transporter
}

const escapeHtml = (value) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#039;')

const createEmailTemplate = (title, content, otp, expireMinutes = 5) => `
  <div style="font-family:Segoe UI,Arial,sans-serif;max-width:600px;margin:0 auto;padding:20px;background:#f5f5f5">
    <div style="background:linear-gradient(135deg,#1a1a1a,#2d2d2d);border-radius:16px;padding:30px;color:#fff">
      <div style="text-align:center;margin-bottom:25px">
        <div style="font-size:50px;margin-bottom:10px">🐔</div>
        <h1 style="color:#ff69b4;margin:0;font-size:24px">Galaxy Chicken</h1>
      </div>
      <h2 style="color:#ff69b4;margin-bottom:15px">${escapeHtml(title)}</h2>
      <p style="color:#ccc;line-height:1.6">${escapeHtml(content)}</p>
      <div style="background:#ff69b4;border-radius:12px;padding:20px;text-align:center;margin:25px 0">
        <span style="font-size:32px;font-weight:bold;letter-spacing:8px;color:#fff">${escapeHtml(otp)}</span>
      </div>
      <p style="color:#999;font-size:13px">
        Mã hết hạn sau <strong style="color:#ff69b4">${expireMinutes} phút</strong><br>
        Không chia sẻ mã này với bất kỳ ai.
      </p>
    </div>
    <p style="text-align:center;color:#999;font-size:12px;margin-top:20px">© Galaxy Chicken</p>
  </div>
`

const sendEmail = async ({ to, subject, html, text }) => {
  const normalizedRecipient = String(to || '').trim().toLowerCase()
  if (!EMAIL_PATTERN.test(normalizedRecipient)) {
    return { success: false, error: 'Địa chỉ email không hợp lệ' }
  }

  try {
    const { email } = getEnv()
    const info = await getTransporter().sendMail({
      from: {
        name: email.fromName,
        address: email.user
      },
      to: normalizedRecipient,
      subject,
      html,
      text
    })
    return {
      success: true,
      messageId: info.messageId,
      accepted: info.accepted?.length || 0
    }
  } catch (error) {
    console.error('Email delivery failed:', error.code || 'UNKNOWN', error.message)
    return {
      success: false,
      error: error.code || 'EMAIL_DELIVERY_FAILED'
    }
  }
}

const generateOTP = () => crypto.randomInt(100000, 1000000).toString()

const sendOtpEmail = ({ email, subject, title, content, otp, expireMinutes }) => sendEmail({
  to: email,
  subject,
  html: createEmailTemplate(
    title,
    content,
    otp,
    expireMinutes
  ),
  text: [
    title,
    content,
    `Mã xác minh: ${otp}`,
    `Mã hết hạn sau ${expireMinutes} phút.`,
    'Không chia sẻ mã này với bất kỳ ai.'
  ].join('\n\n')
})

const sendVerificationOTP = (email, otp, fullName) => sendOtpEmail({
  email,
  subject: 'Xác minh tài khoản Galaxy Chicken',
  title: `Xin chào ${fullName}!`,
  content: 'Cảm ơn bạn đã đăng ký. Nhập mã bên dưới để hoàn tất:',
  otp,
  expireMinutes: 5
})

const sendPasswordResetOTP = (email, otp, fullName) => sendOtpEmail({
  email,
  subject: 'Đặt lại mật khẩu Galaxy Chicken',
  title: 'Đặt lại mật khẩu',
  content: `Xin chào ${fullName}, đây là mã xác minh để đặt lại mật khẩu:`,
  otp,
  expireMinutes: 10
})

const sendChangePasswordOTP = (email, otp, fullName) => sendOtpEmail({
  email,
  subject: 'Xác minh đổi mật khẩu',
  title: 'Đổi mật khẩu',
  content: `Xin chào ${fullName}, đây là mã xác minh để đổi mật khẩu:`,
  otp,
  expireMinutes: 5
})

const sendChangeEmailOTP = (email, otp, fullName) => sendOtpEmail({
  email,
  subject: 'Xác minh địa chỉ email',
  title: 'Xác minh địa chỉ email',
  content: `Xin chào ${fullName}, đây là mã xác minh email của bạn:`,
  otp,
  expireMinutes: 5
})

const verifyEmailConnection = async () => {
  try {
    await getTransporter().verify()
    return { success: true }
  } catch (error) {
    console.error('Email connection verification failed:', error.code || 'UNKNOWN', error.message)
    return { success: false, error: error.code || 'EMAIL_CONNECTION_FAILED' }
  }
}

const sendConfigurationTest = (email) => sendEmail({
  to: email,
  subject: '[Kiểm tra] Galaxy Chicken đã kết nối Gmail',
  html: createEmailTemplate(
    'Kết nối Gmail thành công',
    'Galaxy Chicken đã gửi email thành công. Chức năng xác minh tài khoản đã sẵn sàng.',
    'OK',
    0
  ),
  text: 'Galaxy Chicken đã kết nối Gmail thành công. Chức năng xác minh tài khoản đã sẵn sàng.'
})

module.exports = {
  EMAIL_PATTERN,
  escapeHtml,
  createEmailTemplate,
  generateOTP,
  verifyEmailConnection,
  sendConfigurationTest,
  sendVerificationOTP,
  sendPasswordResetOTP,
  sendChangePasswordOTP,
  sendChangeEmailOTP
}
