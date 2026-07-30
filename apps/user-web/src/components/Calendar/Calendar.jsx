import { useState, useEffect } from 'react'
import { X, ChevronLeft, ChevronRight, Plus, Trash2, Clock, Bell } from 'lucide-react'
import useAccessibleDialog from '../../hooks/useAccessibleDialog'
import './Calendar.css'

function CalendarModal({ onClose }) {
  const [currentDate, setCurrentDate] = useState(new Date())
  const [selectedDate, setSelectedDate] = useState(new Date())
  const [events, setEvents] = useState([])
  const [showAddEvent, setShowAddEvent] = useState(false)
  const [newEvent, setNewEvent] = useState({ title: '', time: '09:00', description: '' })
  const closeDialog = () => showAddEvent ? setShowAddEvent(false) : onClose()
  const dialogRef = useAccessibleDialog(true, closeDialog)

  const STORAGE_KEY = 'galaxy_calendar_events'

  useEffect(() => {
    // Load events from localStorage
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved) {
      setEvents(JSON.parse(saved))
    }
  }, [])

  useEffect(() => {
    // Save events to localStorage
    localStorage.setItem(STORAGE_KEY, JSON.stringify(events))
  }, [events])

  const daysInMonth = (date) => {
    return new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
  }

  const firstDayOfMonth = (date) => {
    return new Date(date.getFullYear(), date.getMonth(), 1).getDay()
  }

  const monthNames = [
    'Tháng 1', 'Tháng 2', 'Tháng 3', 'Tháng 4', 'Tháng 5', 'Tháng 6',
    'Tháng 7', 'Tháng 8', 'Tháng 9', 'Tháng 10', 'Tháng 11', 'Tháng 12'
  ]

  const dayNames = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']

  const prevMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1))
  }

  const nextMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1))
  }

  const goToToday = () => {
    const today = new Date()
    setCurrentDate(today)
    setSelectedDate(today)
  }

  const isToday = (day) => {
    const today = new Date()
    return day === today.getDate() &&
      currentDate.getMonth() === today.getMonth() &&
      currentDate.getFullYear() === today.getFullYear()
  }

  const isSelected = (day) => {
    return day === selectedDate.getDate() &&
      currentDate.getMonth() === selectedDate.getMonth() &&
      currentDate.getFullYear() === selectedDate.getFullYear()
  }

  const getDateKey = (day) => {
    return `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  }

  const getEventsForDay = (day) => {
    const dateKey = getDateKey(day)
    return events.filter(e => e.date === dateKey)
  }

  const getEventsForSelectedDate = () => {
    const dateKey = `${selectedDate.getFullYear()}-${String(selectedDate.getMonth() + 1).padStart(2, '0')}-${String(selectedDate.getDate()).padStart(2, '0')}`
    return events.filter(e => e.date === dateKey).sort((a, b) => a.time.localeCompare(b.time))
  }

  const handleDayClick = (day) => {
    setSelectedDate(new Date(currentDate.getFullYear(), currentDate.getMonth(), day))
  }

  const handleAddEvent = () => {
    if (!newEvent.title.trim()) {
      alert('Vui lòng nhập tiêu đề sự kiện')
      return
    }

    const dateKey = `${selectedDate.getFullYear()}-${String(selectedDate.getMonth() + 1).padStart(2, '0')}-${String(selectedDate.getDate()).padStart(2, '0')}`
    
    const event = {
      id: Date.now(),
      date: dateKey,
      title: newEvent.title,
      time: newEvent.time,
      description: newEvent.description
    }

    setEvents([...events, event])
    setNewEvent({ title: '', time: '09:00', description: '' })
    setShowAddEvent(false)
  }

  const handleDeleteEvent = (eventId) => {
    if (window.confirm('Bạn có chắc muốn xóa sự kiện này?')) {
      setEvents(events.filter(e => e.id !== eventId))
    }
  }

  const formatSelectedDate = () => {
    const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }
    return selectedDate.toLocaleDateString('vi-VN', options)
  }

  const renderCalendarDays = () => {
    const days = []
    const totalDays = daysInMonth(currentDate)
    const firstDay = firstDayOfMonth(currentDate)

    // Empty cells for days before the first day of month
    for (let i = 0; i < firstDay; i++) {
      days.push(<div key={`empty-${i}`} className="calendar-day empty"></div>)
    }

    // Days of the month
    for (let day = 1; day <= totalDays; day++) {
      const dayEvents = getEventsForDay(day)
      days.push(
        <div
          key={day}
          className={`calendar-day ${isToday(day) ? 'today' : ''} ${isSelected(day) ? 'selected' : ''} ${dayEvents.length > 0 ? 'has-events' : ''}`}
          onClick={() => handleDayClick(day)}
        >
          <span className="day-number">{day}</span>
          {dayEvents.length > 0 && (
            <div className="event-dots">
              {dayEvents.slice(0, 3).map((_, i) => (
                <span key={i} className="event-dot"></span>
              ))}
            </div>
          )}
        </div>
      )
    }

    return days
  }

  const selectedEvents = getEventsForSelectedDate()

  return (
    <div className="calendar-overlay" onClick={onClose}>
      <div ref={dialogRef} className="calendar-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Lịch và sự kiện" tabIndex={-1}>
        <button className="close-btn" onClick={onClose} aria-label="Đóng lịch">
          <X size={22} aria-hidden="true" />
        </button>

        <div className="calendar-container">
          {/* Calendar Grid */}
          <div className="calendar-left">
            <div className="calendar-header">
              <button className="nav-btn" onClick={prevMonth} aria-label="Tháng trước">
                <ChevronLeft size={20} aria-hidden="true" />
              </button>
              <div className="month-year">
                <h2>{monthNames[currentDate.getMonth()]}</h2>
                <span>{currentDate.getFullYear()}</span>
              </div>
              <button className="nav-btn" onClick={nextMonth} aria-label="Tháng sau">
                <ChevronRight size={20} aria-hidden="true" />
              </button>
            </div>

            <button className="today-btn" onClick={goToToday}>
              Hôm nay
            </button>

            <div className="calendar-grid">
              <div className="day-names">
                {dayNames.map(day => (
                  <div key={day} className="day-name">{day}</div>
                ))}
              </div>
              <div className="days-grid">
                {renderCalendarDays()}
              </div>
            </div>
          </div>

          {/* Events Panel */}
          <div className="calendar-right">
            <div className="events-header">
              <h3>{formatSelectedDate()}</h3>
              <button className="add-event-btn" onClick={() => setShowAddEvent(true)}>
                <Plus size={18} />
                Thêm sự kiện
              </button>
            </div>

            <div className="events-list">
              {selectedEvents.length === 0 ? (
                <div className="no-events">
                  <Bell size={40} />
                  <p>Không có sự kiện nào</p>
                  <span>Nhấn "Thêm sự kiện" để tạo mới</span>
                </div>
              ) : (
                selectedEvents.map(event => (
                  <div key={event.id} className="event-item">
                    <div className="event-time">
                      <Clock size={14} />
                      {event.time}
                    </div>
                    <div className="event-details">
                      <h4>{event.title}</h4>
                      {event.description && <p>{event.description}</p>}
                    </div>
                    <button className="delete-event" onClick={() => handleDeleteEvent(event.id)}>
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Add Event Modal */}
        {showAddEvent && (
          <div className="add-event-overlay" onClick={() => setShowAddEvent(false)}>
            <div className="add-event-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Thêm sự kiện">
              <h3>Thêm sự kiện mới</h3>
              <p className="event-date">{formatSelectedDate()}</p>
              
              <div className="form-group">
                <label>Tiêu đề *</label>
                <input
                  type="text"
                  placeholder="Nhập tiêu đề sự kiện..."
                  value={newEvent.title}
                  onChange={e => setNewEvent({ ...newEvent, title: e.target.value })}
                  autoFocus
                />
              </div>

              <div className="form-group">
                <label>Thời gian</label>
                <input
                  type="time"
                  value={newEvent.time}
                  onChange={e => setNewEvent({ ...newEvent, time: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label>Mô tả</label>
                <textarea
                  placeholder="Thêm mô tả (tùy chọn)..."
                  value={newEvent.description}
                  onChange={e => setNewEvent({ ...newEvent, description: e.target.value })}
                />
              </div>

              <div className="form-actions">
                <button className="cancel-btn" onClick={() => setShowAddEvent(false)}>
                  Hủy
                </button>
                <button className="save-btn" onClick={handleAddEvent}>
                  Lưu sự kiện
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default CalendarModal
