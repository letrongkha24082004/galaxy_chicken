import { useState, useRef, useCallback } from 'react'
import { Loader } from 'lucide-react'
import './PullToRefresh.css'

function PullToRefresh({ onRefresh, children, disabled = false }) {
  const [pulling, setPulling] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [pullDistance, setPullDistance] = useState(0)
  const containerRef = useRef(null)
  const startY = useRef(0)
  const currentY = useRef(0)
  
  const THRESHOLD = 80
  const MAX_PULL = 120

  const handleTouchStart = useCallback((e) => {
    if (disabled || refreshing) return
    const scrollTop = containerRef.current?.scrollTop || 0
    if (scrollTop > 0) return
    
    startY.current = e.touches[0].clientY
    setPulling(true)
  }, [disabled, refreshing])

  const handleTouchMove = useCallback((e) => {
    if (!pulling || disabled || refreshing) return
    
    currentY.current = e.touches[0].clientY
    const diff = currentY.current - startY.current
    
    if (diff > 0) {
      const distance = Math.min(diff * 0.5, MAX_PULL)
      setPullDistance(distance)
      
      if (distance > 10) {
        e.preventDefault()
      }
    }
  }, [pulling, disabled, refreshing])

  const handleTouchEnd = useCallback(async () => {
    if (!pulling || disabled) return
    
    setPulling(false)
    
    if (pullDistance >= THRESHOLD && onRefresh) {
      setRefreshing(true)
      if (navigator.vibrate) navigator.vibrate(30)
      
      try {
        await onRefresh()
      } catch (error) {
        console.error('Refresh error:', error)
      }
      
      setRefreshing(false)
    }
    
    setPullDistance(0)
  }, [pulling, pullDistance, onRefresh, disabled])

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
