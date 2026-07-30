import { useEffect } from 'react'
import { getViewportMetrics } from '../utils/mobileExperience'

/**
 * Keeps the app aligned with the visible part of a mobile browser.
 * Unlike 100vh, VisualViewport reacts correctly to browser chrome and keyboards.
 */
export default function useMobileViewport() {
  useEffect(() => {
    const root = document.documentElement
    const viewport = window.visualViewport

    const updateViewport = () => {
      const { visibleHeight, keyboardInset, keyboardOpen } = getViewportMetrics(
        window.innerHeight,
        viewport?.height,
        viewport?.offsetTop
      )

      root.style.setProperty('--app-viewport-height', `${visibleHeight}px`)
      root.style.setProperty('--keyboard-inset', `${keyboardInset}px`)
      root.classList.toggle('keyboard-open', keyboardOpen)
    }

    updateViewport()
    window.addEventListener('resize', updateViewport, { passive: true })
    window.addEventListener('orientationchange', updateViewport, { passive: true })
    viewport?.addEventListener('resize', updateViewport, { passive: true })
    viewport?.addEventListener('scroll', updateViewport, { passive: true })

    return () => {
      window.removeEventListener('resize', updateViewport)
      window.removeEventListener('orientationchange', updateViewport)
      viewport?.removeEventListener('resize', updateViewport)
      viewport?.removeEventListener('scroll', updateViewport)
      root.classList.remove('keyboard-open')
    }
  }, [])
}
