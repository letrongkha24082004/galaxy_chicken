import { API_CONFIG } from '../config/api'
import { authenticatedFetch } from '../utils/authenticatedFetch'

const parseResponse = async (response) => {
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(data.message || `Yêu cầu thất bại (${response.status})`)
  }
  return data
}

export const settingsAPI = {
  get: async () => parseResponse(
    await authenticatedFetch(`${API_CONFIG.backend.baseUrl}/settings`)
  ),
  update: async (settings) => parseResponse(
    await authenticatedFetch(`${API_CONFIG.backend.baseUrl}/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings)
    })
  )
}
