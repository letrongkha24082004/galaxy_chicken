const test = require('node:test')
const assert = require('node:assert/strict')
const {
  decryptFinancialData,
  encryptFinancialData,
  maskBankAccount
} = require('../../common/financialData')

const key = Buffer.from('0123456789abcdef0123456789abcdef').toString('base64')

test('payout fields use authenticated encryption and round-trip', () => {
  const encrypted = encryptFinancialData('0123456789', key)
  assert.match(encrypted, /^enc:v1:/)
  assert.notEqual(encrypted, encryptFinancialData('0123456789', key))
  assert.equal(decryptFinancialData(encrypted, key), '0123456789')
  assert.throws(() => decryptFinancialData(encrypted, Buffer.alloc(32, 7).toString('base64')))
})

test('legacy payout values remain readable and account output is masked', () => {
  assert.equal(decryptFinancialData('legacy-value', ''), 'legacy-value')
  assert.equal(maskBankAccount('0123456789'), '••••••6789')
})
