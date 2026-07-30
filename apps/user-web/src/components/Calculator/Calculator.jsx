import React, { useState } from 'react'
import { X, Delete } from 'lucide-react'
import useAccessibleDialog from '../../hooks/useAccessibleDialog'
import './Calculator.css'

function CalculatorModal({ onClose }) {
  const dialogRef = useAccessibleDialog(true, onClose)
  const [display, setDisplay] = useState('0')
  const [equation, setEquation] = useState('')

  const handleNumber = (num) => {
    if (display === '0' || display === 'Error') {
      setDisplay(num)
    } else {
      setDisplay(display + num)
    }
  }

  const handleOperator = (op) => {
    setEquation(display + ' ' + op + ' ')
    setDisplay('0')
  }

  const handleEqual = () => {
    try {
      const match = equation.match(/^(-?(?:\d+(?:\.\d+)?|\.\d+))\s([+\-*/])\s$/)
      if (!match) throw new Error('Phép tính không hợp lệ')
      const left = Number(match[1])
      const right = Number(display)
      const operations = {
        '+': () => left + right,
        '-': () => left - right,
        '*': () => left * right,
        '/': () => right === 0 ? NaN : left / right
      }
      const result = operations[match[2]]()
      if (!Number.isFinite(result)) throw new Error('Kết quả không hợp lệ')
      setDisplay(String(result))
      setEquation('')
    } catch {
      setDisplay('Error')
      setEquation('')
    }
  }

  const handleClear = () => {
    setDisplay('0')
    setEquation('')
  }

  const handleDelete = () => {
    if (display.length > 1) {
      setDisplay(display.slice(0, -1))
    } else {
      setDisplay('0')
    }
  }

  const handleDecimal = () => {
    if (!display.includes('.')) {
      setDisplay(display + '.')
    }
  }

  const buttons = [
    { label: 'C', action: handleClear, type: 'function' },
    { label: '⌫', action: handleDelete, type: 'function' },
    { label: '%', action: () => setDisplay(String(parseFloat(display) / 100)), type: 'function' },
    { label: '÷', action: () => handleOperator('/'), type: 'operator' },
    { label: '7', action: () => handleNumber('7'), type: 'number' },
    { label: '8', action: () => handleNumber('8'), type: 'number' },
    { label: '9', action: () => handleNumber('9'), type: 'number' },
    { label: '×', action: () => handleOperator('*'), type: 'operator' },
    { label: '4', action: () => handleNumber('4'), type: 'number' },
    { label: '5', action: () => handleNumber('5'), type: 'number' },
    { label: '6', action: () => handleNumber('6'), type: 'number' },
    { label: '-', action: () => handleOperator('-'), type: 'operator' },
    { label: '1', action: () => handleNumber('1'), type: 'number' },
    { label: '2', action: () => handleNumber('2'), type: 'number' },
    { label: '3', action: () => handleNumber('3'), type: 'number' },
    { label: '+', action: () => handleOperator('+'), type: 'operator' },
    { label: '0', action: () => handleNumber('0'), type: 'number zero' },
    { label: '.', action: handleDecimal, type: 'number' },
    { label: '=', action: handleEqual, type: 'equal' },
  ]

  return (
    <div className="calculator-overlay" onClick={onClose}>
      <div ref={dialogRef} className="calculator-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Máy tính" tabIndex={-1}>
        <button className="close-btn" onClick={onClose} aria-label="Đóng máy tính">
          <X size={22} aria-hidden="true" />
        </button>

        <h2 className="calculator-title">🧮 Máy tính</h2>

        <div className="calculator-display">
          <div className="equation">{equation}</div>
          <div className="result">{display}</div>
        </div>

        <div className="calculator-buttons">
          {buttons.map((btn, index) => (
            <button
              key={index}
              className={`calc-btn ${btn.type}`}
              onClick={btn.action}
            >
              {btn.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

export default CalculatorModal
