import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './styles/global.css'
import './styles/mobile.css'
import './styles/mobile-hardening.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((error) => {
      console.warn('Không thể đăng ký chế độ ngoại tuyến:', error)
    })
  })
} else if (import.meta.env.DEV && 'serviceWorker' in navigator) {
  const resetDevelopmentServiceWorker = async () => {
    const wasControlled = Boolean(navigator.serviceWorker.controller)
    const registrations = await navigator.serviceWorker.getRegistrations()
    await Promise.all(registrations.map((registration) => registration.unregister()))

    if ('caches' in window) {
      const cacheNames = await caches.keys()
      await Promise.all(
        cacheNames
          .filter((cacheName) => cacheName.startsWith('galaxy-chicken-'))
          .map((cacheName) => caches.delete(cacheName))
      )
    }

    const reloadKey = 'gc-dev-service-worker-reset'
    if (wasControlled && sessionStorage.getItem(reloadKey) !== 'done') {
      sessionStorage.setItem(reloadKey, 'done')
      window.location.reload()
    } else if (!wasControlled) {
      sessionStorage.removeItem(reloadKey)
    }
  }

  void resetDevelopmentServiceWorker().catch((error) => {
    console.warn('Không thể dọn cache development:', error)
  })
}
