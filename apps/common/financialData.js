const crypto = require('crypto')

const ENCRYPTED_PREFIX = 'enc:v1:'

const decodeFinancialDataKey = (value) => {
  const raw = String(value || '').trim()
  if (!raw) return null
  let key
  try {
    key = Buffer.from(raw, 'base64')
  } catch {
    throw new Error('FINANCIAL_DATA_KEY must be a base64-encoded 32-byte key')
  }
  if (key.length !== 32 || key.toString('base64').replace(/=+$/, '') !== raw.replace(/=+$/, '')) {
    throw new Error('FINANCIAL_DATA_KEY must be a base64-encoded 32-byte key')
  }
  return key
}

const encryptFinancialData = (value, encodedKey) => {
  const key = decodeFinancialDataKey(encodedKey)
  if (!key) throw new Error('FINANCIAL_DATA_KEY is required to encrypt payout data')
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const ciphertext = Buffer.concat([
    cipher.update(String(value), 'utf8'),
    cipher.final()
  ])
  const tag = cipher.getAuthTag()
  return `${ENCRYPTED_PREFIX}${Buffer.concat([iv, tag, ciphertext]).toString('base64')}`
}

const decryptFinancialData = (value, encodedKey) => {
  const serialized = String(value || '')
  if (!serialized.startsWith(ENCRYPTED_PREFIX)) return serialized
  const key = decodeFinancialDataKey(encodedKey)
  if (!key) throw new Error('FINANCIAL_DATA_KEY is required to decrypt payout data')

  const payload = Buffer.from(serialized.slice(ENCRYPTED_PREFIX.length), 'base64')
  if (payload.length < 29) throw new Error('Encrypted payout data is malformed')
  const iv = payload.subarray(0, 12)
  const tag = payload.subarray(12, 28)
  const ciphertext = payload.subarray(28)
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
}

const maskBankAccount = (value) => {
  const account = String(value || '').trim()
  if (!account) return ''
  const suffix = account.slice(-4)
  return `${'•'.repeat(Math.max(4, account.length - suffix.length))}${suffix}`
}

module.exports = {
  ENCRYPTED_PREFIX,
  decodeFinancialDataKey,
  decryptFinancialData,
  encryptFinancialData,
  maskBankAccount
}
