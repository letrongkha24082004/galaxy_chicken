export const createFinancialOperationKey = () => {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()

  if (globalThis.crypto?.getRandomValues) {
    const bytes = new Uint8Array(16)
    globalThis.crypto.getRandomValues(bytes)
    return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('')
  }

  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

const waitForRetry = (delayMs, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) {
    reject(signal.reason || new DOMException('Aborted', 'AbortError'))
    return
  }

  let settled = false
  const finish = (callback, value) => {
    if (settled) return
    settled = true
    signal?.removeEventListener('abort', abort)
    callback(value)
  }
  const timeout = globalThis.setTimeout(() => finish(resolve), delayMs)
  const abort = () => {
    globalThis.clearTimeout(timeout)
    finish(reject, signal.reason || new DOMException('Aborted', 'AbortError'))
  }
  signal?.addEventListener('abort', abort, { once: true })
})

export const isRetryableFinancialError = (error, signal) => {
  if (signal?.aborted) return false
  if (!Number.isInteger(error?.status)) return true
  if (error.status === 409) return error.payload?.retryable === true
  return [408, 425, 429, 500, 502, 504].includes(error.status)
}

/**
 * One logical financial operation gets one key. Every automatic retry receives
 * the exact same request options and operation key.
 */
export const runFinancialMutation = async ({
  request,
  url,
  options = {},
  operationKey = createFinancialOperationKey(),
  maxAttempts = 3,
  retryBaseDelayMs = 250
}) => {
  if (typeof request !== 'function') throw new TypeError('request must be a function')
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new TypeError('maxAttempts must be a positive integer')
  }
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(operationKey)) {
    throw new TypeError('operationKey does not match the API contract')
  }

  const requestOptions = {
    ...options,
    headers: {
      ...options.headers,
      'Idempotency-Key': operationKey
    }
  }

  let lastError
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      return await request(url, requestOptions)
    } catch (error) {
      lastError = error
      const retryable = isRetryableFinancialError(error, options.signal)
      if (
        attempt === maxAttempts - 1 ||
        !retryable
      ) {
        if (retryable && error && typeof error === 'object') {
          error.operationKey = operationKey
        }
        throw error
      }
      await waitForRetry(retryBaseDelayMs * (attempt + 1), options.signal)
    }
  }
  throw lastError
}
