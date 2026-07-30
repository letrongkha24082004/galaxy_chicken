import { useState, useRef, useEffect } from 'react'
import { X, ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Download } from 'lucide-react'
import useAccessibleDialog from '../../hooks/useAccessibleDialog'
import { authenticatedFetch as fetch } from '../../utils/authenticatedFetch'
import './ImageViewer.css'

function ImageViewer({ images, initialIndex = 0, onClose }) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex)
  const [scale, setScale] = useState(1)
  const [position, setPosition] = useState({ x: 0, y: 0 })
  const [isDragging, setIsDragging] = useState(false)
  const containerRef = useAccessibleDialog(true, onClose)
  const startPos = useRef({ x: 0, y: 0 })
  const lastPos = useRef({ x: 0, y: 0 })

  const currentImage = images[currentIndex]

  useEffect(() => {
    // Reset zoom when changing images
    setScale(1)
    setPosition({ x: 0, y: 0 })
  }, [currentIndex])

  const handlePrev = () => {
    if (currentIndex > 0) {
      setCurrentIndex(currentIndex - 1)
    }
  }

  const handleNext = () => {
    if (currentIndex < images.length - 1) {
      setCurrentIndex(currentIndex + 1)
    }
  }

  const handleZoomIn = () => {
    setScale(prev => Math.min(prev + 0.5, 3))
  }

  const handleZoomOut = () => {
    setScale(prev => {
      const newScale = Math.max(prev - 0.5, 1)
      if (newScale === 1) setPosition({ x: 0, y: 0 })
      return newScale
    })
  }

  const handleDoubleTap = () => {
    if (scale > 1) {
      setScale(1)
      setPosition({ x: 0, y: 0 })
    } else {
      setScale(2)
    }
  }

  const handleTouchStart = (e) => {
    if (scale > 1) {
      setIsDragging(true)
      startPos.current = {
        x: e.touches[0].clientX - position.x,
        y: e.touches[0].clientY - position.y
      }
    }
  }

  const handleTouchMove = (e) => {
    if (isDragging && scale > 1) {
      const newX = e.touches[0].clientX - startPos.current.x
      const newY = e.touches[0].clientY - startPos.current.y
      setPosition({ x: newX, y: newY })
    }
  }

  const handleTouchEnd = () => {
    setIsDragging(false)
  }

  // Swipe to change image
  const handleSwipe = (e) => {
    if (scale > 1) return
    
    const touch = e.changedTouches[0]
    const diff = touch.clientX - lastPos.current.x
    
    if (Math.abs(diff) > 50) {
      if (diff > 0 && currentIndex > 0) {
        handlePrev()
      } else if (diff < 0 && currentIndex < images.length - 1) {
        handleNext()
      }
    }
  }

  const handleSwipeStart = (e) => {
    lastPos.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
  }

  const handleDownload = async () => {
    try {
      const response = await fetch(currentImage.url)
      const blob = await response.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = currentImage.name || 'image.jpg'
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      window.URL.revokeObjectURL(url)
    } catch (error) {
      console.error('Download error:', error)
    }
  }

  const handleKeyDown = (e) => {
    if (e.key === 'ArrowLeft') handlePrev()
    if (e.key === 'ArrowRight') handleNext()
  }

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [currentIndex])

  return (
    <div className="image-viewer" ref={containerRef} role="dialog" aria-modal="true" aria-label="Trình xem ảnh" tabIndex={-1}>
      <div className="image-viewer-header">
        <span className="image-counter">{currentIndex + 1} / {images.length}</span>
        <div className="image-viewer-actions">
          <button onClick={handleZoomOut} disabled={scale <= 1} aria-label="Thu nhỏ ảnh">
            <ZoomOut size={20} aria-hidden="true" />
          </button>
          <button onClick={handleZoomIn} disabled={scale >= 3} aria-label="Phóng to ảnh">
            <ZoomIn size={20} aria-hidden="true" />
          </button>
          <button onClick={handleDownload} aria-label="Tải ảnh xuống">
            <Download size={20} aria-hidden="true" />
          </button>
          <button onClick={onClose} aria-label="Đóng trình xem ảnh">
            <X size={20} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div 
        className="image-viewer-content"
        onTouchStart={(e) => {
          handleTouchStart(e)
          handleSwipeStart(e)
        }}
        onTouchMove={handleTouchMove}
        onTouchEnd={(e) => {
          handleTouchEnd()
          handleSwipe(e)
        }}
        onDoubleClick={handleDoubleTap}
      >
        {currentIndex > 0 && (
          <button className="nav-btn nav-prev" onClick={handlePrev} aria-label="Ảnh trước">
            <ChevronLeft size={32} aria-hidden="true" />
          </button>
        )}

        <img
          src={currentImage.url}
          alt={currentImage.name || 'Image'}
          style={{
            transform: `scale(${scale}) translate(${position.x / scale}px, ${position.y / scale}px)`,
            transition: isDragging ? 'none' : 'transform 0.2s ease'
          }}
          draggable={false}
        />

        {currentIndex < images.length - 1 && (
          <button className="nav-btn nav-next" onClick={handleNext} aria-label="Ảnh tiếp theo">
            <ChevronRight size={32} aria-hidden="true" />
          </button>
        )}
      </div>

      {images.length > 1 && (
        <div className="image-viewer-dots">
          {images.map((_, index) => (
            <button
              key={index}
              className={`dot ${index === currentIndex ? 'active' : ''}`}
              onClick={() => setCurrentIndex(index)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

export default ImageViewer
