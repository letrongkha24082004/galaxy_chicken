const assert = require('node:assert/strict')
const test = require('node:test')

const {
  LOGIN_HISTORY_INSERT_SQL,
  loginMetadata,
  withLoginHistoryInputs
} = require('../../common/loginHistory')

test('login metadata giới hạn IP và user-agent theo schema', () => {
  const request = {
    ip: `127.0.0.1-${'x'.repeat(100)}`,
    get: (name) => name === 'user-agent' ? 'agent'.repeat(100) : null
  }
  const metadata = loginMetadata(request)

  assert.equal(metadata.ipAddress.length, 50)
  assert.equal(metadata.deviceInfo.length, 255)
})

test('LoginHistory chỉ nhận trạng thái success/failed và bind tham số', () => {
  const inputs = new Map()
  const databaseRequest = {
    input(name, type, value) {
      void type
      inputs.set(name, value)
      return this
    }
  }
  const sql = {
    Int: 'int',
    NVarChar: (length) => `nvarchar(${length})`
  }

  const returned = withLoginHistoryInputs(databaseRequest, sql, {
    userId: 7,
    status: 'failed',
    request: { ip: '127.0.0.1', headers: { 'user-agent': 'test-agent' } }
  })

  assert.equal(returned, databaseRequest)
  assert.equal(inputs.get('loginHistoryUserId'), 7)
  assert.equal(inputs.get('loginHistoryStatus'), 'failed')
  assert.equal(inputs.get('loginHistoryIp'), '127.0.0.1')
  assert.equal(inputs.get('loginHistoryDevice'), 'test-agent')
  assert.match(LOGIN_HISTORY_INSERT_SQL, /INSERT INTO LoginHistory/)
  assert.throws(() => withLoginHistoryInputs(databaseRequest, sql, {
    userId: 7,
    status: 'blocked',
    request: {}
  }), /success or failed/)
})
