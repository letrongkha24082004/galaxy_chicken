import { useState, useRef, useCallback } from 'react'
import { Loader } from 'lucide-react'
import './PullToRefresh.css'

function findScrollParent(element) {
  let current = element?.parentElement
  while (current) {
    const { overflowY } = window.getComputedStyle(current)
    if (/(auto|scroll|overlay)/.test(overflowY)) return current
    current = current.parentElement
  }
  return document.scrollingElement
}

function PullToRefresh({ onRefresh, children, disabled = false }) {
  const [refreshing, setRefreshing] = useState(false)
  const [pullDistance, setPullDistance] = useState(0)
  const containerRef = useRef(null)
  const gestureRef = useRef({ eligible: false, pulling: false, startY: 0 })
  const pullDistanceRef = useRef(0)
  
  const THRESHOLD = 80
  const MAX_PULL = 120

  const handleTouchStart = useCallback((e) => {
    if (disabled || refreshing) return
    const scrollParent = findScrollParent(containerRef.current)
    const scrollTop = scrollParent?.scrollTop || 0
    gestureRef.current = {
      eligible: scrollTop <= 1,
      pulling: false,
      startY: e.touches[0].clientY
    }
    pullDistanceRef.current = 0
  }, [disabled, refreshing])

  const handleTouchMove = useCallback((e) => {
    const gesture = gestureRef.current
    if (!gesture.eligible || disabled || refreshing) return

    const diff = e.touches[0].clientY - gesture.startY
    if (diff <= 0) {
      // An upward swipe belongs to the normal feed scroll, never pull-to-refresh.
      gesture.eligible = false
      gesture.pulling = false
      pullDistanceRef.current = 0
      setPullDistance(0)
      return
    }

    const distance = Math.min(diff * 0.5, MAX_PULL)
    gesture.pulling = true
    pullDistanceRef.current = distance
    setPullDistance(distance)

    if (distance > 10) {
      e.preventDefault()
    }
  }, [disabled, refreshing])

  const handleTouchEnd = useCallback(async () => {
    const shouldRefresh = (
      gestureRef.current.pulling &&
      pullDistanceRef.current >= THRESHOLD &&
      Boolean(onRefresh)
    )
    gestureRef.current = { eligible: false, pulling: false, startY: 0 }
    pullDistanceRef.current = 0
    setPullDistance(0)

    if (shouldRefresh && !disabled) {
      setRefreshing(true)
      if (navigator.vibrate) navigator.vibrate(30)
      
      try {
        await onRefresh()
      } catch (error) {
        console.error('Refresh error:', error)
      }
      
      setRefreshing(false)
    }
  }, [onRefresh, disabled])

  const handleTouchCancel = useCallback(() => {
    gestureRef.current = { eligible: false, pulling: false, startY: 0 }
    pullDistanceRef.current = 0
    setPullDistance(0)
  }, [])

  const indicatorStyle = {
    transform: `translateY(${refreshing ? THRESHOLD : pullDistance}px)`,
    opacity: refreshing ? 1 : Math.min(pullDistance / THRESHOLD, 1)
  }

  const progress = Math.min((pullDistance / THRESHOLD) * 100, 100)

  return (
    <div 
      className="pull-to-refresh-container"
      ref={containerRef}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
    >
      <div className="pull-indicator" style={indicatorStyle}>
        {refreshing ? (
          <Loader className="pull-spinner" size={24} />
        ) : (
          <div className="pull-progress">
            <svg viewBox="0 0 36 36" className="pull-circle">
              <path
                className="pull-circle-bg"
                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
              />
              <path
                className="pull-circle-progress"
                strokeDasharray={`${progress}, 100`}
                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
              />
            </svg>
            {pullDistance >= THRESHOLD && <span className="pull-text">Thả để làm mới</span>}
          </div>
        )}
      </div>
      <div 
        className="pull-content"
        style={{ transform: `translateY(${refreshing ? THRESHOLD : pullDistance}px)` }}
      >
        {children}
      </div>
    </div>
  )
}

export default PullToRefresh
