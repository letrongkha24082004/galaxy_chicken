import { useRef, useState } from 'react'
import { X } from 'lucide-react'
import useAccessibleDialog from '../../hooks/useAccessibleDialog'
import './BottomSheet.css'

function BottomSheet({ 
  isOpen, 
  onClose, 
  title, 
  children, 
  height = 'auto',
  showHandle = true,
  showClose = true,
  fullScreen = false
}) {
  const sheetRef = useAccessibleDialog(isOpen, onClose)
  const [isDragging, setIsDragging] = useState(false)
  const [dragY, setDragY] = useState(0)
  const startY = useRef(0)
  const currentY = useRef(0)

  const handleTouchStart = (e) => {
    if (!showHandle) return
    startY.current = e.touches[0].clientY
    setIsDragging(true)
  }

  const handleTouchMove = (e) => {
    if (!isDragging) return
    currentY.current = e.touches[0].clientY
    const diff = currentY.current - startY.current
    if (diff > 0) {
      setDragY(diff)
    }
  }

  const handleTouchEnd = () => {
    if (!isDragging) return
    setIsDragging(false)
    
    if (dragY > 100) {
      onClose()
    }
    setDragY(0)
  }

  const handleOverlayClick = (e) => {
    if (e.target === e.currentTarget) {
      onClose()
    }
  }

  if (!isOpen) return null

  return (
    <div className="bottom-sheet-overlay" onClick={handleOverlayClick}>
      <div 
        ref={sheetRef}
        className={`bottom-sheet ${fullScreen ? 'bottom-sheet-fullscreen' : ''}`}
        style={{ 
          height: fullScreen ? '100%' : height,
          transform: `translateY(${dragY}px)`,
          transition: isDragging ? 'none' : 'transform 0.3s ease'
        }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        role="dialog"
        aria-modal="true"
        aria-label={title || 'Bảng tùy chọn'}
        tabIndex={-1}
      >
        {showHandle && (
          <div className="bottom-sheet-handle">
            <div className="handle-bar" />
          </div>
        )}
        
        {(title || showClose) && (
          <div className="bottom-sheet-header">
            <h3 className="bottom-sheet-title">{title}</h3>
            {showClose && (
              <button className="bottom-sheet-close" onClick={onClose} aria-label="Đóng">
                <X size={20} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
        
        <div className="bottom-sheet-content">
          {children}
        </div>
      </div>
    </div>
  )
}

export default BottomSheet
