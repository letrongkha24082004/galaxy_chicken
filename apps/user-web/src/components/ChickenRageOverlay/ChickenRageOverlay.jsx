import { useCallback, useEffect, useRef, useState } from 'react'
import '../Sidebar/Sidebar.css'

const RAGE_DURATION_MS = 5000

export const CHICKEN_RAGE_MESSAGES = [
  'Cục cục! Cho mình nghỉ một chút! 😤',
  'Ôi, bấm nhiều quá rồi! 🔥',
  'Gà Galaxy đang chóng mặt! 💫',
  'Từ từ thôi bạn ơi! 🐔',
  'Một quãng nghỉ nhé! 🌟'
]

const FIRE_PARTICLES = Array.from({ length: 20 }, (_, index) => ({
  id: index,
  delay: index * 0.1,
  x: (index * 37 + 11) % 100
}))

function createRageEggs() {
  return Array.from({ length: 5 }, (_, index) => ({
    id: `${Date.now()}-${index}`,
    x: Math.random() * 100 - 50,
    y: Math.random() * 100 - 50,
    rotation: Math.random() * 720 - 360,
    delay: index * 0.1
  }))
}

export function getRandomChickenRageMessage() {
  return CHICKEN_RAGE_MESSAGES[
    Math.floor(Math.random() * CHICKEN_RAGE_MESSAGES.length)
  ]
}

export function useChickenRage(duration = RAGE_DURATION_MS) {
  const [isRaging, setIsRaging] = useState(false)
  const [rageMessage, setRageMessage] = useState('')
  const [rageEggs, setRageEggs] = useState([])
  const timersRef = useRef([])

  const clearTimers = useCallback(() => {
    timersRef.current.forEach(clearTimeout)
    timersRef.current = []
  }, [])

  const dismissRage = useCallback(() => {
    clearTimers()
    setIsRaging(false)
    setRageMessage('')
    setRageEggs([])
  }, [clearTimers])

  const triggerRage = useCallback((message = getRandomChickenRageMessage()) => {
    clearTimers()
    setRageMessage(message)
    setRageEggs(createRageEggs())
    setIsRaging(true)

    timersRef.current = [
      setTimeout(() => setRageEggs([]), 2000),
      setTimeout(() => {
        setIsRaging(false)
        setRageMessage('')
        timersRef.current = []
      }, duration)
    ]
  }, [clearTimers, duration])

  useEffect(() => clearTimers, [clearTimers])

  return {
    isRaging,
    rageMessage,
    rageEggs,
    triggerRage,
    dismissRage
  }
}

function ChickenRageOverlay({ open, message, eggs, onDismiss }) {
  if (!open) return null

  return (
    <div
      className="rage-mode-overlay"
      role="status"
      aria-live="assertive"
      aria-label={message}
    >
      <button
        type="button"
        className="rage-dismiss"
        onClick={onDismiss}
        aria-label="Đóng hiệu ứng"
      >
        ×
      </button>

      <div className="fire-background" aria-hidden="true">
        {FIRE_PARTICLES.map((particle) => (
          <span
            key={particle.id}
            className="fire-particle"
            style={{
              '--delay': `${particle.delay}s`,
              '--x': `${particle.x}%`
            }}
          >
            🔥
          </span>
        ))}
      </div>

      <div className="rage-chicken" aria-hidden="true">
        <span className="rage-chicken-icon">
          <img src="/chicken-gian.png" alt="" />
        </span>
        <div className="rage-aura" />
        <div className="rage-flames">
          <span className="flame flame-1">🔥</span>
          <span className="flame flame-2">🔥</span>
          <span className="flame flame-3">🔥</span>
          <span className="flame flame-4">🔥</span>
          <span className="flame flame-5">🔥</span>
        </div>
      </div>

      <div className="rage-message">
        <span>{message}</span>
      </div>

      {eggs.map((egg) => (
        <span
          key={egg.id}
          className="rage-egg"
          aria-hidden="true"
          style={{
            '--egg-x': `${egg.x}vw`,
            '--egg-y': `${egg.y}vh`,
            '--egg-rotation': `${egg.rotation}deg`,
            animationDelay: `${egg.delay}s`
          }}
        >
          🥚
        </span>
      ))}
    </div>
  )
}

export default ChickenRageOverlay
