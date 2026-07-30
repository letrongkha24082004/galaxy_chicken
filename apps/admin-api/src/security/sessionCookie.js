const jwt = require('jsonwebtoken')
const { getEnv } = require('../config/env')

const SESSION_COOKIE = 'gc_admin_session'
const safeDecode = (value) => {
  try { return decodeURIComponent(value) } catch { return value }
}

const parseCookies = (header = '') => Object.fromEntries(
  String(header)
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const separator = part.indexOf('=')
      if (separator < 0) return [part, '']
      return [
        safeDecode(part.slice(0, separator)),
        safeDecode(part.slice(separator + 1))
      ]
    })
)

const readSessionToken = (request) => {
  const authorization = request.get?.('Authorization') || request.headers?.authorization || ''
  const [scheme, bearerToken] = authorization.trim().split(/\s+/, 2)
  if (
    scheme?.toLowerCase() === 'bearer' &&
    bearerToken &&
    bearerToken !== 'null' &&
    bearerToken !== 'undefined'
  ) {
    return bearerToken
  }
  return parseCookies(request.headers?.cookie)[SESSION_COOKIE] || null
}

const setSessionCookie = (response, token) => {
  const decoded = jwt.decode(token)
  response.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: getEnv().isProduction,
    sameSite: 'strict',
    path: '/',
    maxAge: decoded?.exp ? Math.max(0, decoded.exp * 1000 - Date.now()) : 8 * 60 * 60 * 1000
  })
}

const clearSessionCookie = (response) => {
  response.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    secure: getEnv().isProduction,
    sameSite: 'strict',
    path: '/'
  })
}

module.exports = { SESSION_COOKIE, clearSessionCookie, readSessionToken, setSessionCookie }
