const nativeFetch = globalThis.fetch.bind(globalThis)

export const authenticatedFetch = async (url, options = {}) => {
  const response = await nativeFetch(url, {
    ...options,
    credentials: 'include'
  })

  if (response.status === 401) {
    window.dispatchEvent(new CustomEvent('gc:session-expired'))
  }

  return response
}
