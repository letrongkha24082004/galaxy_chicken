const test = require('node:test')
const assert = require('node:assert/strict')
const { sanitizeInput, validatePagination, validateId } = require('../src/middleware/validate')

test('sanitizeInput preserves plain text and removes prototype-pollution keys', () => {
  const input = JSON.parse(
    '{"content":" <script>\\"x\\" & A</script> ","flags":[true,3],"__proto__":{"admin":true}}'
  )
  assert.deepEqual(
    sanitizeInput(input),
    {
      content: ' <script>"x" & A</script> ',
      flags: [true, 3]
    }
  )
})

test('validatePagination clamps unsafe values', () => {
  const req = { query: { page: '-2', limit: '1000' } }
  validatePagination(req, {}, () => {})
  assert.deepEqual(req.pagination, { page: 1, limit: 50, offset: 0 })
})

test('validateId accepts positive integers and rejects invalid ids', () => {
  const validReq = { params: { userId: '42' } }
  validateId('userId')(validReq, {}, () => {})
  assert.equal(validReq.params.userId, 42)

  let statusCode
  let responseBody
  const response = {
    status(code) {
      statusCode = code
      return this
    },
    json(body) {
      responseBody = body
    }
  }
  validateId('userId')({ params: { userId: 'abc' } }, response, () => {
    assert.fail('next không được gọi')
  })
  assert.equal(statusCode, 400)
  assert.equal(responseBody.success, false)
})
