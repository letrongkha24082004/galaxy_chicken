import { useState, useRef, useEffect } from 'react'
import { X, Plus, Trash2 } from 'lucide-react'
import useAccessibleDialog from '../../hooks/useAccessibleDialog'
import './SpinWheel.css'

const colors = ['#ff6b6b', '#ffd93d', '#6bcb77', '#4d96ff', '#ff6b9d', '#c9b1ff', '#ff9f43', '#54a0ff', '#5f27cd', '#00d2d3']

function SpinWheel({ onClose }) {
  const dialogRef = useAccessibleDialog(true, onClose)
  const [items, setItems] = useState(['', ''])
  const [isSpinning, setIsSpinning] = useState(false)
  const [rotation, setRotation] = useState(0)
  const [result, setResult] = useState(null)
  const canvasRef = useRef(null)

  const validItems = items.filter(item => item.trim() !== '')

  // Vẽ vòng quay
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    
    const ctx = canvas.getContext('2d')
    const centerX = canvas.width / 2
    const centerY = canvas.height / 2
    const radius = Math.min(centerX, centerY) - 10

    ctx.clearRect(0, 0, canvas.width, canvas.height)

    if (validItems.length < 2) {
      // Vẽ vòng tròn trống
      ctx.beginPath()
      ctx.arc(centerX, centerY, radius, 0, 2 * Math.PI)
      ctx.fillStyle = '#333'
      ctx.fill()
      ctx.strokeStyle = '#ff69b4'
      ctx.lineWidth = 4
      ctx.stroke()
      
      ctx.fillStyle = '#888'
      ctx.font = '16px Arial'
      ctx.textAlign = 'center'
      ctx.fillText('Nhập ít nhất 2', centerX, centerY - 10)
      ctx.fillText('lựa chọn', centerX, centerY + 15)
      return
    }

    const segmentAngle = (2 * Math.PI) / validItems.length

    validItems.forEach((item, index) => {
      const startAngle = index * segmentAngle - Math.PI / 2
      const endAngle = startAngle + segmentAngle

      // Vẽ segment
      ctx.beginPath()
      ctx.moveTo(centerX, centerY)
      ctx.arc(centerX, centerY, radius, startAngle, endAngle)
      ctx.closePath()
      ctx.fillStyle = colors[index % colors.length]
      ctx.fill()
      ctx.strokeStyle = 'rgba(255,255,255,0.3)'
      ctx.lineWidth = 2
      ctx.stroke()

      // Vẽ text
      ctx.save()
      ctx.translate(centerX, centerY)
      ctx.rotate(startAngle + segmentAngle / 2)
      ctx.textAlign = 'right'
      ctx.fillStyle = 'white'
      ctx.font = 'bold 14px Arial'
      ctx.shadowColor = 'rgba(0,0,0,0.5)'
      ctx.shadowBlur = 3
      
      const text = item.length > 12 ? item.substring(0, 12) + '...' : item
      ctx.fillText(text, radius - 15, 5)
      ctx.restore()
    })

    // Vẽ tâm
    ctx.beginPath()
    ctx.arc(centerX, centerY, 20, 0, 2 * Math.PI)
    ctx.fillStyle = '#ff69b4'
    ctx.fill()
    ctx.strokeStyle = 'white'
    ctx.lineWidth = 3
    ctx.stroke()

  }, [validItems])

  const addItem = () => {
    if (items.length < 10) {
      setItems([...items, ''])
    }
  }

  const removeItem = (index) => {
    if (items.length > 2) {
      setItems(items.filter((_, i) => i !== index))
    }
  }

  const updateItem = (index, value) => {
    const newItems = [...items]
    newItems[index] = value
    setItems(newItems)
  }

  const spinWheel = () => {
    if (isSpinning || validItems.length < 2) return
    
    setIsSpinning(true)
    setResult(null)
    
    const spins = 5 + Math.random() * 5
    const randomAngle = Math.random() * 360
    const totalRotation = rotation + (spins * 360) + randomAngle
    
    setRotation(totalRotation)
    
    setTimeout(() => {
      const finalAngle = (360 - (totalRotation % 360)) % 360
      const segmentAngle = 360 / validItems.length
      const prizeIndex = Math.floor(finalAngle / segmentAngle)
      setResult(validItems[prizeIndex % validItems.length])
      setIsSpinning(false)
    }, 4000)
  }

  return (
    <div className="spinwheel-overlay" onClick={onClose}>
      <div ref={dialogRef} className="spinwheel-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Vòng quay ngẫu nhiên" tabIndex={-1}>
        <button className="spinwheel-close" onClick={onClose} aria-label="Đóng vòng quay">
          <X size={24} aria-hidden="true" />
        </button>
        
        <h2 className="spinwheel-title">🎰 Vòng Quay Random</h2>
        
        <div className="spinwheel-content">
          <div className="input-section">
            <h3>Nhập các lựa chọn:</h3>
            <div className="items-list">
              {items.map((item, index) => (
                <div key={index} className="item-input-row">
                  <span className="item-color" style={{ background: colors[index % colors.length] }}></span>
                  <input
                    type="text"
                    value={item}
                    onChange={(e) => updateItem(index, e.target.value)}
                    placeholder={`Lựa chọn ${index + 1}`}
                    className="item-input"
                  />
                  {items.length > 2 && (
                    <button className="remove-btn" onClick={() => removeItem(index)}>
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              ))}
            </div>
            {items.length < 10 && (
              <button className="add-btn" onClick={addItem}>
                <Plus size={18} /> Thêm lựa chọn
              </button>
            )}
          </div>

          <div className="wheel-section">
            <div className="wheel-wrapper">
              <div className="wheel-pointer">▼</div>
              <div 
                className="wheel-canvas-container"
                style={{ transform: `rotate(${rotation}deg)` }}
              >
                <canvas ref={canvasRef} width={280} height={280} />
              </div>
            </div>
            
            <button 
              className={`spin-button ${isSpinning ? 'spinning' : ''}`}
              onClick={spinWheel}
              disabled={isSpinning || validItems.length < 2}
            >
              {isSpinning ? '🎲 Đang quay...' : '🎯 QUAY!'}
            </button>
            
            {result && (
              <div className="spin-result">
                <span className="result-label">🎉 Kết quả:</span>
                <span className="result-text">{result}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

export default SpinWheel
