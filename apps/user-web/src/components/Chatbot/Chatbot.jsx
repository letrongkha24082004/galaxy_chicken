import { useState, useRef, useEffect } from 'react'
import { X, Send, Bot, User, Loader, Trash2, Sparkles } from 'lucide-react'
import { API_CONFIG } from '../../config/api'
import { authenticatedFetch as fetch } from '../../utils/authenticatedFetch'
import useAccessibleDialog from '../../hooks/useAccessibleDialog'
import './Chatbot.css'

function Chatbot({ onClose }) {
  const dialogRef = useAccessibleDialog(true, onClose)
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      content: 'Xin chào! 👋 Tôi là Galaxy AI, trợ lý thông minh của Galaxy Chicken. Tôi có thể giúp gì cho bạn hôm nay?'
    }
  ])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const messagesEndRef = useRef(null)
  const inputRef = useRef(null)

  useEffect(() => {
    scrollToBottom()
  }, [messages])

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }

  const sendMessage = async () => {
    if (!input.trim() || loading) return

    const userMessage = input.trim()
    setInput('')
    
    const newMessages = [...messages, { role: 'user', content: userMessage }]
    setMessages(newMessages)
    setLoading(true)

    try {
      // Tạo context từ lịch sử chat
      const chatHistory = newMessages.map(msg => 
        `${msg.role === 'assistant' ? 'Galaxy AI' : 'User'}: ${msg.content}`
      ).join('\n')

      const systemPrompt = `Bạn là Galaxy AI, trợ lý ảo thân thiện của mạng xã hội Galaxy Chicken. 
Hãy trả lời ngắn gọn, vui vẻ và hữu ích bằng tiếng Việt.
Sử dụng emoji phù hợp để tạo không khí thân thiện.
Galaxy Chicken có các tính năng: đăng bài, kết bạn, nhắn tin, gọi video, xem video ngắn (GalaxyVideo), thời tiết, bản đồ, máy tính, lịch, vòng quay may mắn.

Lịch sử trò chuyện:
${chatHistory}

Hãy trả lời tin nhắn cuối cùng của user.`

      const response = await fetch(API_CONFIG.integrations.chatUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ prompt: systemPrompt })
      })

      const data = await response.json()

      if (!response.ok || !data.success) {
        throw new Error(data.message || 'API Error')
      }

      const botResponse = data.text || 'Xin lỗi, tôi không thể trả lời lúc này.'
      setMessages(prev => [...prev, { role: 'assistant', content: botResponse }])

    } catch (error) {
      console.error('Chatbot error:', error)
      // Fallback to local response nếu API lỗi
      const fallbackResponse = getLocalResponse(userMessage)
      setMessages(prev => [...prev, { role: 'assistant', content: fallbackResponse }])
    }

    setLoading(false)
  }

  // Fallback responses khi API không khả dụng
  const getLocalResponse = (userMessage) => {
    const msg = userMessage.toLowerCase()
    
    if (msg.includes('xin chào') || msg.includes('hello') || msg.includes('hi') || msg.includes('chào')) {
      return 'Chào bạn! 👋 Rất vui được gặp bạn. Tôi có thể giúp gì cho bạn?'
    }
    if (msg.includes('tên') && (msg.includes('gì') || msg.includes('là'))) {
      return 'Tôi là Galaxy AI, trợ lý ảo của mạng xã hội Galaxy Chicken! 🐔✨'
    }
    if (msg.includes('cảm ơn') || msg.includes('thank')) {
      return 'Không có gì! Rất vui được giúp bạn! 😊🐔'
    }
    if (msg.includes('đăng bài') || msg.includes('post')) {
      return 'Để đăng bài, bạn vào Trang chủ và nhấn vào ô "Bạn đang nghĩ gì?". Bạn có thể thêm ảnh, video và chọn quyền riêng tư! 📝✨'
    }
    if (msg.includes('kết bạn') || msg.includes('bạn bè')) {
      return 'Để kết bạn, vào mục "Bạn bè" ở sidebar, xem gợi ý và nhấn "Kết bạn". Bạn cũng có thể tìm kiếm người dùng! 👥💖'
    }
    if (msg.includes('video') || msg.includes('galaxyvideo')) {
      return 'GalaxyVideo là tính năng xem video ngắn giống TikTok! Vào mục "GalaxyVideo" để xem và đăng video ngắn. 🎬🔥'
    }
    if (msg.includes('tin nhắn') || msg.includes('chat') || msg.includes('nhắn')) {
      return 'Để nhắn tin, vào mục "Tin nhắn" ở sidebar. Bạn có thể chat 1-1 hoặc tạo nhóm chat! 💬'
    }
    
    return 'Xin lỗi, tôi đang gặp sự cố kết nối. Vui lòng thử lại sau! 🙏'
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      sendMessage()
    }
  }

  const clearChat = () => {
    setMessages([
      {
        role: 'assistant',
        content: 'Cuộc trò chuyện đã được xóa. Tôi có thể giúp gì cho bạn? 🐔'
      }
    ])
  }

  const suggestedQuestions = [
    'Hướng dẫn đăng bài',
    'Cách kết bạn',
    'GalaxyVideo là gì?',
    'Kể chuyện cười đi'
  ]

  return (
    <div className="chatbot-overlay" onClick={onClose}>
      <div ref={dialogRef} className="chatbot-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Trợ lý Galaxy AI" tabIndex={-1}>
        <div className="chatbot-header">
          <div className="chatbot-title">
            <div className="bot-avatar">
              <Sparkles size={20} />
            </div>
            <div>
              <h3>Galaxy AI</h3>
              <span className="bot-status">
                <span className="status-dot"></span>
                Powered by Gemini
              </span>
            </div>
          </div>
          <div className="chatbot-actions">
            <button className="clear-btn" onClick={clearChat} title="Xóa cuộc trò chuyện" aria-label="Xóa cuộc trò chuyện">
              <Trash2 size={18} aria-hidden="true" />
            </button>
            <button className="close-btn" onClick={onClose} aria-label="Đóng Galaxy AI">
              <X size={22} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="chatbot-messages">
          {messages.map((msg, index) => (
            <div key={index} className={`message ${msg.role === 'assistant' ? 'bot' : 'user'}`}>
              <div className="message-avatar">
                {msg.role === 'assistant' ? <Bot size={18} /> : <User size={18} />}
              </div>
              <div className="message-content">
                <p>{msg.content}</p>
              </div>
            </div>
          ))}
          
          {loading && (
            <div className="message bot">
              <div className="message-avatar">
                <Bot size={18} />
              </div>
              <div className="message-content typing">
                <span></span>
                <span></span>
                <span></span>
              </div>
            </div>
          )}
          
          <div ref={messagesEndRef} />
        </div>

        {messages.length === 1 && (
          <div className="suggested-questions">
            <p>Gợi ý câu hỏi:</p>
            <div className="suggestions">
              {suggestedQuestions.map((q, i) => (
                <button key={i} onClick={() => setInput(q)}>
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="chatbot-input">
          <textarea
            ref={inputRef}
            placeholder="Nhập tin nhắn..."
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={loading}
            rows={1}
          />
          <button 
            className="send-btn" 
            onClick={sendMessage} 
            disabled={loading || !input.trim()}
          >
            {loading ? <Loader className="spinner" size={20} /> : <Send size={20} />}
          </button>
        </div>
      </div>
    </div>
  )
}

export default Chatbot
