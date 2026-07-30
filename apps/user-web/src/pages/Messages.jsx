import { useState, useEffect, useRef, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { Search, Loader, ArrowLeft, Phone, Video, MoreVertical, Send, Image, Paperclip, Smile, X, Trash2, Ban, Edit3, FileText, User, ChevronRight, ChevronDown, Settings, Bell, BellOff, ImageIcon, File, Users, UserPlus, LogOut } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useSocket } from '../context/SocketContext'
import { messagesAPI, uploadAPI, usersAPI } from '../services/api'
import VideoCall from '../components/VideoCall/VideoCall'
import CreateGroupModal from '../components/CreateGroupModal/CreateGroupModal'
import { ConversationSkeleton } from '../components/Skeleton/Skeleton'
import { useToast } from '../components/Toast/Toast'
import useAccessibleDialog from '../hooks/useAccessibleDialog'
import { getMediaUrl, getServerUrl } from '../utils/url'
import './Messages.css'

function Messages() {
  const { conversationId } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const { socket, isConnected } = useSocket()
  const toast = useToast()
  
  // Conversations state
  const [conversations, setConversations] = useState([])
  const [searchQuery, setSearchQuery] = useState('')
  const [loadingConversations, setLoadingConversations] = useState(true)
  
  // Chat state
  const [selectedConversation, setSelectedConversation] = useState(null)
  const [messages, setMessages] = useState([])
  const [message, setMessage] = useState('')
  const [loadingMessages, setLoadingMessages] = useState(false)
  const [sending, setSending] = useState(false)
  const [otherUser, setOtherUser] = useState(null)
  
  // Right panel state
  const [showRightPanel, setShowRightPanel] = useState(true)
  const [expandedSections, setExpandedSections] = useState({
    info: true,
    customize: false,
    media: false,
    files: false,
    privacy: false,
    members: true,
    groupActions: false
  })
  const [sharedMedia, setSharedMedia] = useState([])
  const [sharedFiles, setSharedFiles] = useState([])
  
  // Nickname modal
  const [showNicknameModal, setShowNicknameModal] = useState(false)
  const [nickname, setNickname] = useState('')
  
  // Message search
  const [showMessageSearch, setShowMessageSearch] = useState(false)
  const [messageSearchQuery, setMessageSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState([])
  
  // Video call
  const [showVideoCall, setShowVideoCall] = useState(false)
  const [callType, setCallType] = useState(null)
  const [incomingCall, setIncomingCall] = useState(null)
  const [incomingSignal, setIncomingSignal] = useState(null)
  
  // Group chat
  const [showCreateGroup, setShowCreateGroup] = useState(false)
  const [groupMembers, setGroupMembers] = useState([])
  const [currentConversation, setCurrentConversation] = useState(null)
  const [showAddMemberModal, setShowAddMemberModal] = useState(false)
  const [addMemberSearch, setAddMemberSearch] = useState('')
  const [addMemberResults, setAddMemberResults] = useState([])
  const [selectedNewMembers, setSelectedNewMembers] = useState([])
  const [isMuted, setIsMuted] = useState(false)
  
  // Message actions (new features)
  const [selectedMessage, setSelectedMessage] = useState(null)
  const [showMessageMenu, setShowMessageMenu] = useState(false)
  const [menuPosition, setMenuPosition] = useState({ x: 0, y: 0 })
  const [replyingTo, setReplyingTo] = useState(null)
  const [editingMessage, setEditingMessage] = useState(null)
  const [showEmojiPicker, setShowEmojiPicker] = useState(false)
  const [showReactionPicker, setShowReactionPicker] = useState(null)
  const [typingUsers, setTypingUsers] = useState([])
  const [showForwardModal, setShowForwardModal] = useState(false)
  
  const messagesEndRef = useRef(null)
  const fileInputRef = useRef(null)
  const socketRef = useRef(null)
  const typingTimeoutRef = useRef(null)
  const selectedConversationRef = useRef(null)
  const incomingCallRef = useRef(null)
  const queuedIncomingIceCandidatesRef = useRef([])
  const incomingCallSignalingReadyRef = useRef(false)

  const resetCallState = useCallback(() => {
    setShowVideoCall(false)
    setCallType(null)
    setIncomingCall(null)
    setIncomingSignal(null)
    incomingCallRef.current = null
    queuedIncomingIceCandidatesRef.current = []
    incomingCallSignalingReadyRef.current = false
  }, [])

  const rejectIncomingCall = useCallback(() => {
    const callerId = incomingCallRef.current?.UserId
    if (callerId && socketRef.current) {
      socketRef.current.emit('reject_call', {
        callerId,
        reason: 'rejected'
      })
    }
    resetCallState()
  }, [resetCallState])

  const nicknameDialogRef = useAccessibleDialog(showNicknameModal, () => setShowNicknameModal(false))
  const forwardDialogRef = useAccessibleDialog(showForwardModal, () => setShowForwardModal(false))
  const addMemberDialogRef = useAccessibleDialog(showAddMemberModal, () => {
    setShowAddMemberModal(false)
    setSelectedNewMembers([])
    setAddMemberSearch('')
    setAddMemberResults([])
  })
  const incomingCallDialogRef = useAccessibleDialog(
    Boolean(incomingCall) && !showVideoCall,
    rejectIncomingCall
  )

  useEffect(() => {
    selectedConversationRef.current = selectedConversation
    setTypingUsers([])
  }, [selectedConversation])

  useEffect(() => {
    if (!socket) return undefined
    socketRef.current = socket

    const handleIncomingCall = (data) => {
      const caller = {
        UserId: data.callerId,
        FullName: data.callerName,
        Avatar: data.callerAvatar
      }
      incomingCallRef.current = caller
      queuedIncomingIceCandidatesRef.current = []
      incomingCallSignalingReadyRef.current = false
      setIncomingCall(caller)
      setCallType(data.callType)
      setIncomingSignal(data.signal)
    }

    const handleIncomingIceCandidate = (data) => {
      const callerId = Number(incomingCallRef.current?.UserId)
      if (
        !callerId
        || incomingCallSignalingReadyRef.current
        || (data.senderId && Number(data.senderId) !== callerId)
        || !data.candidate
      ) {
        return
      }
      if (queuedIncomingIceCandidatesRef.current.length < 256) {
        queuedIncomingIceCandidatesRef.current.push(data.candidate)
      }
    }

    // Typing indicator
    const handleUserTyping = (data) => {
      if (Number(data.conversationId) === Number(selectedConversationRef.current) && data.userId !== user?.UserId) {
        setTypingUsers(prev => {
          if (!prev.find(u => u.userId === data.userId)) {
            return [...prev, { userId: data.userId, fullName: data.fullName }]
          }
          return prev
        })
      }
    }

    const handleUserStopTyping = (data) => {
      if (Number(data.conversationId) === Number(selectedConversationRef.current)) {
        setTypingUsers(prev => prev.filter(u => u.userId !== data.userId))
      }
    }

    // New message realtime
    const handleNewMessage = (data) => {
      if (Number(data.conversationId) === Number(selectedConversationRef.current)) {
        setMessages(prev => (
          prev.some(messageItem => messageItem.MessageId === data.message?.MessageId)
            ? prev
            : [...prev, data.message]
        ))
      }
      fetchConversations()
    }

    // Message deleted
    const handleMessageDeleted = (data) => {
      setMessages(prev => prev.filter(m => m.MessageId !== data.messageId))
    }

    // Message edited
    const handleMessageEdited = (data) => {
      setMessages(prev => prev.map(m => 
        m.MessageId === data.messageId ? { ...m, Content: data.content, IsEdited: true } : m
      ))
    }

    // Reaction update
    const handleReactionUpdate = (data) => {
      setMessages(prev => prev.map(m => 
        m.MessageId === data.messageId ? { ...m, Reactions: data.reactions } : m
      ))
    }

    socket.on('incoming_call', handleIncomingCall)
    socket.on('ice_candidate', handleIncomingIceCandidate)
    socket.on('user_typing', handleUserTyping)
    socket.on('user_stop_typing', handleUserStopTyping)
    socket.on('new_message', handleNewMessage)
    socket.on('message_deleted', handleMessageDeleted)
    socket.on('message_edited', handleMessageEdited)
    socket.on('reaction_update', handleReactionUpdate)

    fetchConversations()
    
    return () => {
      socket.off('incoming_call', handleIncomingCall)
      socket.off('ice_candidate', handleIncomingIceCandidate)
      socket.off('user_typing', handleUserTyping)
      socket.off('user_stop_typing', handleUserStopTyping)
      socket.off('new_message', handleNewMessage)
      socket.off('message_deleted', handleMessageDeleted)
      socket.off('message_edited', handleMessageEdited)
      socket.off('reaction_update', handleReactionUpdate)
      if (socketRef.current === socket) socketRef.current = null
    }
  }, [socket, user?.UserId])


  useEffect(() => {
    if (conversationId) {
      setSelectedConversation(parseInt(conversationId))
      fetchMessages(conversationId)
      fetchConversationInfo(conversationId)
      fetchSharedMedia(conversationId)
    }
  }, [conversationId])

  useEffect(() => {
    if (!selectedConversation) return undefined

    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        fetchMessages(selectedConversation)
        if (!isConnected) fetchConversations()
      }
    }

    // Khi realtime gián đoạn, đồng bộ nhanh hơn để người nhận vẫn thấy tin mới.
    const interval = setInterval(refreshWhenVisible, isConnected ? 30000 : 5000)
    document.addEventListener('visibilitychange', refreshWhenVisible)
    window.addEventListener('online', refreshWhenVisible)

    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
      window.removeEventListener('online', refreshWhenVisible)
    }
  }, [selectedConversation, isConnected])

  useEffect(() => {
    scrollToBottom()
  }, [messages])

  const fetchConversations = async () => {
    try {
      const data = await messagesAPI.getConversations()
      setConversations(Array.isArray(data) ? data : [])
    } catch (error) {
      console.error('Lỗi lấy conversations:', error)
    }
    setLoadingConversations(false)
  }

  const fetchConversationInfo = async (convId) => {
    try {
      const conversations = await messagesAPI.getConversations()
      if (Array.isArray(conversations)) {
        const conv = conversations.find(c => c.ConversationId === parseInt(convId))
        if (conv) {
          setCurrentConversation(conv)
          setOtherUser({
            UserId: conv.UserId,
            FullName: conv.FullName || conv.GroupName,
            Avatar: conv.Avatar,
            IsOnline: conv.IsOnline,
            Nickname: conv.Nickname
          })
          
          // Nếu là group, lấy danh sách thành viên
          if (conv.ConversationType === 'group') {
            const members = await messagesAPI.getGroupMembers(convId)
            setGroupMembers(Array.isArray(members) ? members : [])
          } else {
            setGroupMembers([])
          }
        }
      }
    } catch (error) {
      console.error('Lỗi lấy thông tin conversation:', error)
    }
  }

  const fetchMessages = async (convId) => {
    try {
      const data = await messagesAPI.getMessages(convId)
      if (Array.isArray(data)) {
        setMessages(data)
      }
    } catch (error) {
      console.error('Lỗi lấy tin nhắn:', error)
    }
    setLoadingMessages(false)
  }

  const fetchSharedMedia = async (convId) => {
    try {
      const data = await messagesAPI.getSharedMedia(convId)
      if (Array.isArray(data)) {
        // Ảnh và video là media
        setSharedMedia(data.filter(m => m.MediaType === 'image' || m.MediaType === 'video'))
        // File là các loại khác
        setSharedFiles(data.filter(m => m.MediaType === 'file'))
      }
    } catch (error) {
      console.error('Lỗi lấy media:', error)
    }
  }

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }

  const handleSelectConversation = (conv) => {
    setSelectedConversation(conv.ConversationId)
    setLoadingMessages(true)
    navigate(`/messages/${conv.ConversationId}`)
    setOtherUser({
      UserId: conv.UserId,
      FullName: conv.FullName,
      Avatar: conv.Avatar,
      IsOnline: conv.IsOnline,
      Nickname: conv.Nickname
    })
    fetchMessages(conv.ConversationId)
    fetchSharedMedia(conv.ConversationId)
  }

  const handleSend = async () => {
    if (!message.trim() || !selectedConversation) return
    
    // Nếu đang edit
    if (editingMessage) {
      await saveEdit()
      return
    }

    setSending(true)
    try {
      let result
      
      if (replyingTo) {
        // Reply tin nhắn
        result = await messagesAPI.replyMessage(replyingTo.MessageId, message)
        setReplyingTo(null)
      } else {
        // Gửi tin nhắn thường
        result = await messagesAPI.sendMessage(selectedConversation, message)
      }
      
      if (result.MessageId) {
        setMessages(prev => [...prev, {
          MessageId: result.MessageId,
          Content: message,
          MessageType: 'text',
          CreatedAt: result.CreatedAt || new Date().toISOString(),
          UserId: user?.UserId,
          FullName: user?.FullName,
          Avatar: user?.Avatar,
          ReplyToMessageId: replyingTo?.MessageId,
          ReplyToContent: replyingTo?.Content,
          ReplyToUser: replyingTo?.FullName
        }])
        setMessage('')
      }
    } catch (error) {
      console.error('Lỗi gửi tin nhắn:', error)
      toast.error(error.message || 'Không thể gửi tin nhắn')
    }
    setSending(false)
  }

  const handleKeyPress = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  // Typing indicator
  const handleTyping = () => {
    if (!selectedConversation || !socketRef.current) return
    
    socketRef.current.emit('typing_start', {
      conversationId: selectedConversation,
      userId: user?.UserId,
      fullName: user?.FullName
    })

    // Clear previous timeout
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current)
    }

    // Stop typing after 2 seconds of no input
    typingTimeoutRef.current = setTimeout(() => {
      socketRef.current.emit('typing_stop', {
        conversationId: selectedConversation,
        userId: user?.UserId
      })
    }, 2000)
  }

  // Message context menu
  const handleMessageContextMenu = (e, msg) => {
    e.preventDefault()
    setSelectedMessage(msg)
    setMenuPosition({ x: e.clientX, y: e.clientY })
    setShowMessageMenu(true)
  }

  const handleMessageLongPress = (msg) => {
    setSelectedMessage(msg)
    setShowMessageMenu(true)
  }

  // Reply
  const handleReply = () => {
    setReplyingTo(selectedMessage)
    setShowMessageMenu(false)
  }

  const cancelReply = () => {
    setReplyingTo(null)
  }

  // Edit message
  const handleEdit = () => {
    if (selectedMessage?.UserId !== user?.UserId) return
    setEditingMessage(selectedMessage)
    setMessage(selectedMessage.Content)
    setShowMessageMenu(false)
  }

  const cancelEdit = () => {
    setEditingMessage(null)
    setMessage('')
  }

  const saveEdit = async () => {
    if (!editingMessage || !message.trim()) return
    try {
      await messagesAPI.editMessage(editingMessage.MessageId, message)
      setMessages(prev => prev.map(m => 
        m.MessageId === editingMessage.MessageId ? { ...m, Content: message, IsEdited: true } : m
      ))
      setEditingMessage(null)
      setMessage('')
    } catch (error) {
      console.error('Lỗi sửa tin nhắn:', error)
    }
  }

  // Delete message
  const handleDelete = async (forEveryone = false) => {
    if (!selectedMessage) return
    try {
      await messagesAPI.deleteMessage(selectedMessage.MessageId, forEveryone)
      setMessages(prev => prev.filter(m => m.MessageId !== selectedMessage.MessageId))
      setShowMessageMenu(false)
    } catch (error) {
      console.error('Lỗi xóa tin nhắn:', error)
    }
  }

  // React to message
  const handleReact = async (reactionType) => {
    if (!showReactionPicker) return
    try {
      await messagesAPI.reactMessage(showReactionPicker.MessageId, reactionType)
      // Update local state
      const newReaction = `${reactionType}:${user?.UserId}`
      setMessages(prev => prev.map(m => {
        if (m.MessageId === showReactionPicker.MessageId) {
          const reactions = m.Reactions ? m.Reactions.split(',') : []
          const existingIndex = reactions.findIndex(r => r.endsWith(`:${user?.UserId}`))
          if (existingIndex >= 0) {
            if (reactions[existingIndex].startsWith(reactionType)) {
              reactions.splice(existingIndex, 1) // Remove if same
            } else {
              reactions[existingIndex] = newReaction // Update
            }
          } else {
            reactions.push(newReaction) // Add new
          }
          return { ...m, Reactions: reactions.join(',') }
        }
        return m
      }))
      setShowReactionPicker(null)
    } catch (error) {
      console.error('Lỗi react:', error)
    }
  }

  // Forward message
  const handleForward = () => {
    setShowForwardModal(true)
    setShowMessageMenu(false)
  }

  const forwardToConversation = async (convId) => {
    if (!selectedMessage) return
    try {
      await messagesAPI.forwardMessage(selectedMessage.MessageId, [convId])
      setShowForwardModal(false)
      setSelectedMessage(null)
    } catch (error) {
      console.error('Lỗi forward:', error)
    }
  }

  // Copy message
  const handleCopy = () => {
    if (selectedMessage?.Content) {
      navigator.clipboard.writeText(selectedMessage.Content)
      setShowMessageMenu(false)
    }
  }

  // Parse reactions string to object
  const parseReactions = (reactionsStr) => {
    if (!reactionsStr) return {}
    const reactions = {}
    reactionsStr.split(',').forEach(r => {
      const [type, userId] = r.split(':')
      if (!reactions[type]) reactions[type] = []
      reactions[type].push(parseInt(userId))
    })
    return reactions
  }

  // Emoji list
  const emojis = ['😀', '😂', '😍', '🥰', '😎', '🤔', '😢', '😡', '👍', '👎', '❤️', '🔥', '🎉', '💯', '🙏', '👏']
  const reactionEmojis = [
    { type: 'like', emoji: '👍' },
    { type: 'love', emoji: '❤️' },
    { type: 'haha', emoji: '😂' },
    { type: 'wow', emoji: '😮' },
    { type: 'sad', emoji: '😢' },
    { type: 'angry', emoji: '😡' }
  ]

  const handleFileUpload = async (e) => {
    const file = e.target.files[0]
    if (!file || !selectedConversation) return

    setSending(true)
    try {
      const result = await uploadAPI.uploadFile(file)
      if (result.success && result.file) {
        let messageType = 'file'
        if (file.type.startsWith('image/')) {
          messageType = 'image'
        } else if (file.type.startsWith('video/')) {
          messageType = 'video'
        }
        
        const sendResult = await messagesAPI.sendMessage(selectedConversation, result.file.FileUrl, messageType)
        if (sendResult.MessageId) {
          setMessages(prev => [...prev, {
            MessageId: sendResult.MessageId,
            Content: result.file.FileUrl,
            MessageType: messageType,
            CreatedAt: sendResult.CreatedAt || new Date().toISOString(),
            UserId: user?.UserId,
            FullName: user?.FullName,
            Avatar: user?.Avatar
          }])
        }
        fetchSharedMedia(selectedConversation)
      }
    } catch (error) {
      console.error('Lỗi upload:', error)
    }
    setSending(false)
    e.target.value = ''
  }

  const handleDeleteChat = async () => {
    if (!selectedConversation) return
    if (window.confirm('Bạn có chắc muốn xóa đoạn chat này?')) {
      try {
        await messagesAPI.deleteConversation(selectedConversation)
        setSelectedConversation(null)
        setMessages([])
        setOtherUser(null)
        fetchConversations()
        navigate('/messages')
      } catch (error) {
        console.error('Lỗi xóa chat:', error)
      }
    }
  }

  const handleBlockUser = async () => {
    if (!selectedConversation || !otherUser) return
    if (window.confirm(`Bạn có chắc muốn chặn ${otherUser.FullName}?`)) {
      try {
        await messagesAPI.blockUser(selectedConversation)
        navigate('/messages')
      } catch (error) {
        console.error('Lỗi chặn:', error)
      }
    }
  }

  const handleSetNickname = async () => {
    if (!nickname.trim() || !selectedConversation || !otherUser) return
    try {
      await messagesAPI.setNickname(selectedConversation, otherUser.UserId, nickname)
      setOtherUser({ ...otherUser, Nickname: nickname })
      setShowNicknameModal(false)
      fetchConversations()
    } catch (error) {
      console.error('Lỗi đặt biệt danh:', error)
    }
  }

  // Group functions
  const handleLeaveGroup = async () => {
    if (!selectedConversation) return
    if (window.confirm('Bạn có chắc muốn rời khỏi nhóm này?')) {
      try {
        await messagesAPI.leaveGroup(selectedConversation)
        setSelectedConversation(null)
        setMessages([])
        setOtherUser(null)
        setCurrentConversation(null)
        fetchConversations()
        navigate('/messages')
      } catch (error) {
        console.error('Lỗi rời nhóm:', error)
      }
    }
  }

  const handleAddMembers = async (userIds) => {
    if (!selectedConversation || !userIds.length) return
    try {
      await messagesAPI.addGroupMembers(selectedConversation, userIds)
      fetchConversationInfo(selectedConversation)
      setShowAddMemberModal(false)
      setSelectedNewMembers([])
      setAddMemberSearch('')
      setAddMemberResults([])
    } catch (error) {
      console.error('Lỗi thêm thành viên:', error)
    }
  }

  const handleSearchAddMember = async (query) => {
    setAddMemberSearch(query)
    if (!query.trim()) {
      setAddMemberResults([])
      return
    }
    try {
      const results = await usersAPI.search(query)
      // Filter out existing members
      const existingIds = groupMembers.map(m => m.UserId)
      const filtered = (Array.isArray(results) ? results : []).filter(u => !existingIds.includes(u.UserId))
      setAddMemberResults(filtered)
    } catch (error) {
      console.error('Lỗi tìm kiếm:', error)
    }
  }

  const toggleSelectNewMember = (user) => {
    setSelectedNewMembers(prev => {
      const exists = prev.find(u => u.UserId === user.UserId)
      if (exists) {
        return prev.filter(u => u.UserId !== user.UserId)
      }
      return [...prev, user]
    })
  }

  const confirmAddMembers = async () => {
    if (!selectedNewMembers.length) return
    await handleAddMembers(selectedNewMembers.map(u => u.UserId))
  }

  const handleToggleMute = async () => {
    if (!selectedConversation) return
    try {
      const result = await messagesAPI.muteConversation(selectedConversation, !isMuted)
      if (result.muted !== undefined) {
        setIsMuted(result.muted)
      }
    } catch (error) {
      console.error('Lỗi mute:', error)
    }
  }

  const handleCall = (type) => {
    // Bỏ check online để cho phép gọi bất cứ lúc nào
    // Nếu người nhận offline, sẽ báo lỗi sau
    console.log('Starting call:', type, 'to user:', otherUser)
    setCallType(type)
    setShowVideoCall(true)
  }

  const toggleSection = (section) => {
    setExpandedSections(prev => ({ ...prev, [section]: !prev[section] }))
  }

  // Search messages in conversation
  const handleMessageSearch = (query) => {
    setMessageSearchQuery(query)
    if (!query.trim()) {
      setSearchResults([])
      return
    }
    const results = messages.filter(msg => 
      msg.MessageType === 'text' && 
      msg.Content?.toLowerCase().includes(query.toLowerCase())
    )
    setSearchResults(results)
  }

  const scrollToMessage = (messageId) => {
    const element = document.getElementById(`message-${messageId}`)
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'center' })
      element.classList.add('highlight')
      setTimeout(() => element.classList.remove('highlight'), 2000)
    }
  }

  const filteredConversations = conversations.filter(conv =>
    conv.FullName?.toLowerCase().includes(searchQuery.toLowerCase())
  )

  const formatTime = (dateString) => {
    if (!dateString) return ''
    const date = new Date(dateString)
    date.setHours(date.getHours() - 7)
    return date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
  }

  const formatConvTime = (dateString) => {
    if (!dateString) return ''
    const date = new Date(dateString)
    date.setHours(date.getHours() - 7)
    const now = new Date()
    const diff = Math.floor((now - date) / 1000)
    if (diff < 60) return 'Vừa xong'
    if (diff < 3600) return `${Math.floor(diff / 60)} phút`
    if (diff < 86400) return `${Math.floor(diff / 3600)} giờ`
    return `${Math.floor(diff / 86400)} ngày`
  }

  const formatDate = (dateString) => {
    if (!dateString) return ''
    const date = new Date(dateString)
    date.setHours(date.getHours() - 7)
    const today = new Date()
    const yesterday = new Date(today)
    yesterday.setDate(yesterday.getDate() - 1)
    if (date.toDateString() === today.toDateString()) return 'Hôm nay'
    if (date.toDateString() === yesterday.toDateString()) return 'Hôm qua'
    return date.toLocaleDateString('vi-VN')
  }

  const getAvatarUrl = (userObj) => {
    if (userObj?.Avatar && userObj.Avatar !== 'default-avatar.png') {
      return `${getServerUrl()}/uploads/images/${userObj.Avatar}`
    }
    return `https://api.dicebear.com/7.x/avataaars/svg?seed=${userObj?.UserId || 'default'}`
  }

  const groupMessagesByDate = () => {
    const groups = {}
    messages.forEach(msg => {
      const date = formatDate(msg.CreatedAt)
      if (!groups[date]) groups[date] = []
      groups[date].push(msg)
    })
    return groups
  }

  const messageGroups = groupMessagesByDate()


  return (
    <div className={`messages-container ${selectedConversation ? 'chat-open' : ''}`}>
      {/* Video Call */}
      {showVideoCall && socketRef.current && (
        <VideoCall
          socket={socketRef.current}
          user={user}
          otherUser={incomingCall || otherUser}
          callType={callType}
          isIncoming={!!incomingCall}
          incomingSignal={incomingSignal}
          queuedIceCandidatesRef={queuedIncomingIceCandidatesRef}
          onSignalingReady={() => {
            incomingCallSignalingReadyRef.current = true
          }}
          autoAccept={Boolean(incomingCall)}
          onClose={resetCallState}
        />
      )}

      {/* Incoming Call */}
      {incomingCall && !showVideoCall && (
        <div className="incoming-call-overlay">
          <div ref={incomingCallDialogRef} className="incoming-call-content" role="dialog" aria-modal="true" aria-label={`Cuộc gọi đến từ ${incomingCall.FullName}`} tabIndex={-1}>
            <img src={getAvatarUrl(incomingCall)} alt="" className="calling-avatar" />
            <h3>{incomingCall.FullName}</h3>
            <p>{callType === 'video' ? 'Cuộc gọi video đến' : 'Cuộc gọi thoại đến'}</p>
            <div className="incoming-call-actions">
              <button className="reject-btn" onClick={rejectIncomingCall}>Từ chối</button>
              <button className="accept-btn" onClick={() => setShowVideoCall(true)}>Trả lời</button>
            </div>
          </div>
        </div>
      )}

      {/* LEFT PANEL - Conversations List */}
      <div className="conversations-panel">
        <div className="conversations-header">
          <h2>Đoạn chat</h2>
          <span
            className={`realtime-status ${isConnected ? 'connected' : 'syncing'}`}
            title={isConnected ? 'Đang nhận tin nhắn theo thời gian thực' : 'Realtime gián đoạn, đang đồng bộ định kỳ'}
          >
            {isConnected ? 'Trực tuyến' : 'Đang đồng bộ'}
          </span>
          <div className="header-actions">
            <button className="header-action-btn" onClick={() => setShowCreateGroup(true)} title="Tạo nhóm" aria-label="Tạo nhóm trò chuyện">
              <Users size={20} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="conversations-search">
          <Search size={16} />
          <input
            type="text"
            placeholder="Tìm kiếm trên Messenger"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        <div className="conversations-list">
          {loadingConversations ? (
            <div className="loading-center"><Loader className="spinner" size={30} /></div>
          ) : filteredConversations.length === 0 ? (
            <div className="no-conversations">
              <p>Chưa có cuộc trò chuyện</p>
            </div>
          ) : (
            filteredConversations.map(conv => (
              <div
                key={conv.ConversationId}
                className={`conversation-item ${selectedConversation === conv.ConversationId ? 'active' : ''} ${conv.UnreadCount > 0 ? 'unread' : ''} ${conv.ConversationType === 'group' ? 'group-chat' : ''}`}
                onClick={() => handleSelectConversation(conv)}
              >
                <div className="conv-avatar">
                  {conv.ConversationType === 'group' ? (
                    <div className="group-avatar-icon">
                      <Users size={24} />
                    </div>
                  ) : (
                    <>
                      <img src={getAvatarUrl(conv)} alt={conv.FullName} />
                      {conv.IsOnline && <span className="online-dot"></span>}
                    </>
                  )}
                </div>
                <div className="conv-info">
                  <h4>{conv.Nickname || conv.FullName || conv.GroupName}</h4>
                  <p>
                    {conv.ConversationType === 'group' && <span className="member-count">{conv.MemberCount} thành viên · </span>}
                    {conv.LastMessage || 'Bắt đầu trò chuyện'} · {formatConvTime(conv.LastMessageTime)}
                  </p>
                </div>
                {conv.UnreadCount > 0 && <span className="unread-badge">{conv.UnreadCount}</span>}
              </div>
            ))
          )}
        </div>
      </div>

      {/* CENTER PANEL - Chat Area */}
      <div className="chat-panel">
        {!selectedConversation ? (
          <div className="no-chat-selected">
            <div className="no-chat-icon">💬</div>
            <h3>Chọn một cuộc trò chuyện</h3>
            <p>Chọn từ danh sách bên trái để bắt đầu nhắn tin</p>
          </div>
        ) : (
          <>
            <div className="chat-header">
              <button 
                className="mobile-back-btn" 
                onClick={() => {
                  setSelectedConversation(null)
                  setOtherUser(null)
                  navigate('/messages')
                }}
                style={{ display: 'none' }}
              >
                <ArrowLeft size={18} />
              </button>
              <div className="chat-user" onClick={() => setShowRightPanel(!showRightPanel)}>
                <div className="chat-avatar">
                  <img src={getAvatarUrl(otherUser)} alt="" />
                  {otherUser?.IsOnline && <span className="online-indicator"></span>}
                </div>
                <div className="chat-user-info">
                  <h4>{otherUser?.Nickname || otherUser?.FullName || 'Đang tải...'}</h4>
                  <span>{otherUser?.IsOnline ? 'Đang hoạt động' : 'Offline'}</span>
                </div>
              </div>
              <div className="chat-actions">
                <button onClick={() => handleCall('audio')} title="Gọi thoại"><Phone size={20} /></button>
                <button onClick={() => handleCall('video')} title="Gọi video"><Video size={20} /></button>
                <button onClick={() => setShowRightPanel(!showRightPanel)} title="Thông tin"><MoreVertical size={20} /></button>
              </div>
            </div>

            <div className="chat-messages">
              {loadingMessages ? (
                <div className="loading-center"><Loader className="spinner" size={30} /></div>
              ) : messages.length === 0 ? (
                <div className="no-messages">
                  <img src={getAvatarUrl(otherUser)} alt="" />
                  <h4>{otherUser?.FullName}</h4>
                  <p>Bắt đầu cuộc trò chuyện!</p>
                </div>
              ) : (
                Object.entries(messageGroups).map(([date, msgs]) => (
                  <div key={date} className="message-group">
                    <div className="date-divider"><span>{date}</span></div>
                    {msgs.map(msg => {
                      const reactions = parseReactions(msg.Reactions)
                      const isMe = msg.UserId === user?.UserId
                      
                      return (
                        <div 
                          key={msg.MessageId} 
                          id={`message-${msg.MessageId}`} 
                          className={`message ${isMe ? 'me' : 'other'}`}
                          onContextMenu={(e) => handleMessageContextMenu(e, msg)}
                        >
                          {!isMe && (
                            <img src={getAvatarUrl(msg)} alt="" className="message-avatar" />
                          )}
                          <div className="message-content-wrapper">
                            {/* Reply preview */}
                            {msg.ReplyToMessageId && (
                              <div className="reply-preview" onClick={() => scrollToMessage(msg.ReplyToMessageId)}>
                                <span className="reply-user">{msg.ReplyToUser}</span>
                                <span className="reply-text">{msg.ReplyToContent?.substring(0, 50)}...</span>
                              </div>
                            )}
                            
                            <div 
                              className={`message-bubble ${msg.MessageType === 'image' || msg.MessageType === 'video' ? 'media-bubble' : ''}`}
                              onDoubleClick={() => setShowReactionPicker(msg)}
                            >
                              {msg.MessageType === 'image' ? (
                                <img src={`${getServerUrl()}${msg.Content}`} alt="" className="message-image" />
                              ) : msg.MessageType === 'video' ? (
                                <video 
                                  src={`${getServerUrl()}${msg.Content}`} 
                                  controls 
                                  className="message-video"
                                  preload="metadata"
                                />
                              ) : msg.MessageType === 'file' ? (
                                <a href={`${getServerUrl()}${msg.Content}`} target="_blank" rel="noopener noreferrer" className="message-file">
                                  <FileText size={18} /> Tệp đính kèm
                                </a>
                              ) : (
                                <p>{msg.Content}</p>
                              )}
                              {Array.isArray(msg.Media) && msg.Media.some(
                                (attachment) => attachment.MediaUrl !== msg.Content
                              ) && (
                                <div className="message-attachments">
                                  {msg.Media
                                    .filter((attachment) => attachment.MediaUrl !== msg.Content)
                                    .map((attachment) => (
                                      attachment.MediaType === 'image' ? (
                                        <img
                                          key={attachment.MediaId}
                                          src={getMediaUrl(attachment.MediaUrl)}
                                          alt=""
                                          className="message-image"
                                        />
                                      ) : attachment.MediaType === 'video' ? (
                                        <video
                                          key={attachment.MediaId}
                                          src={getMediaUrl(attachment.MediaUrl)}
                                          controls
                                          className="message-video"
                                          preload="metadata"
                                        />
                                      ) : (
                                        <a
                                          key={attachment.MediaId}
                                          href={getMediaUrl(attachment.MediaUrl)}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="message-file"
                                        >
                                          <FileText size={18} />
                                          {attachment.FileName || 'Tệp đính kèm'}
                                        </a>
                                      )
                                    ))}
                                </div>
                              )}
                              <div className="message-meta">
                                {msg.IsEdited && <span className="edited-label">đã chỉnh sửa</span>}
                                <span className="message-time">{formatTime(msg.CreatedAt)}</span>
                                {isMe && <span className="message-status">{msg.IsRead ? '✓✓' : '✓'}</span>}
                              </div>
                            </div>

                            {/* Reactions */}
                            {Object.keys(reactions).length > 0 && (
                              <div className="message-reactions">
                                {Object.entries(reactions).map(([type, users]) => (
                                  <span 
                                    key={type} 
                                    className={`reaction-badge ${users.includes(user?.UserId) ? 'my-reaction' : ''}`}
                                    onClick={() => handleReact(type)}
                                  >
                                    {reactionEmojis.find(r => r.type === type)?.emoji} {users.length}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                ))
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Typing indicator */}
            {typingUsers.length > 0 && (
              <div className="typing-indicator">
                <span className="typing-dots">
                  <span></span><span></span><span></span>
                </span>
                <span className="typing-text">
                  {typingUsers.map(u => u.fullName).join(', ')} đang nhập...
                </span>
              </div>
            )}

            <div className="chat-input">
              {/* Reply preview */}
              {replyingTo && (
                <div className="reply-input-preview">
                  <div className="reply-info">
                    <span>Đang trả lời <strong>{replyingTo.FullName}</strong></span>
                    <p>{replyingTo.Content?.substring(0, 50)}...</p>
                  </div>
                  <button onClick={cancelReply} aria-label="Hủy trả lời"><X size={18} aria-hidden="true" /></button>
                </div>
              )}

              {/* Edit preview */}
              {editingMessage && (
                <div className="edit-input-preview">
                  <div className="edit-info">
                    <Edit3 size={16} />
                    <span>Đang chỉnh sửa tin nhắn</span>
                  </div>
                  <button onClick={cancelEdit} aria-label="Hủy chỉnh sửa"><X size={18} aria-hidden="true" /></button>
                </div>
              )}

              <input type="file" ref={fileInputRef} onChange={handleFileUpload} hidden />
              <button onClick={() => fileInputRef.current?.click()}><Image size={20} /></button>
              <button onClick={() => fileInputRef.current?.click()}><Paperclip size={20} /></button>
              <div className="input-wrapper">
                <input
                  type="text"
                  placeholder="Aa"
                  value={message}
                  onChange={(e) => {
                    setMessage(e.target.value)
                    handleTyping()
                  }}
                  onKeyDown={handleKeyPress}
                />
                <button className="emoji-btn" onClick={() => setShowEmojiPicker(!showEmojiPicker)}>
                  <Smile size={20} />
                </button>
                
                {/* Emoji Picker */}
                {showEmojiPicker && (
                  <div className="emoji-picker">
                    {emojis.map(emoji => (
                      <button key={emoji} onClick={() => {
                        setMessage(prev => prev + emoji)
                        setShowEmojiPicker(false)
                      }}>{emoji}</button>
                    ))}
                  </div>
                )}
              </div>
              <button className="send-btn" onClick={handleSend} disabled={sending || !message.trim()}>
                {sending ? <Loader size={18} /> : <Send size={18} />}
              </button>
            </div>
          </>
        )}
      </div>

      {/* RIGHT PANEL - User Info / Group Info */}
      {selectedConversation && showRightPanel && (
        <div className="info-panel">
          <div className="info-header">
            {currentConversation?.ConversationType === 'group' ? (
              <div className="group-avatar-large">
                <Users size={40} />
              </div>
            ) : (
              <img src={getAvatarUrl(otherUser)} alt="" />
            )}
            <h3>{currentConversation?.ConversationType === 'group' ? currentConversation?.GroupName : (otherUser?.Nickname || otherUser?.FullName)}</h3>
            <span>
              {currentConversation?.ConversationType === 'group' 
                ? `${groupMembers.length} thành viên` 
                : (otherUser?.IsOnline ? 'Đang hoạt động' : 'Offline')}
            </span>
          </div>

          {/* Actions cho Private Chat */}
          {currentConversation?.ConversationType !== 'group' && (
            <div className="info-actions">
              <button onClick={() => navigate(`/profile/${otherUser?.UserId}`)}>
                <User size={18} />
                <span>Trang cá nhân</span>
              </button>
              <button onClick={handleToggleMute} className={isMuted ? 'active' : ''}>
                {isMuted ? <BellOff size={18} /> : <Bell size={18} />}
                <span>{isMuted ? 'Bật thông báo' : 'Tắt thông báo'}</span>
              </button>
              <button onClick={() => setShowMessageSearch(!showMessageSearch)}>
                <Search size={18} /><span>Tìm kiếm</span>
              </button>
            </div>
          )}

          {/* Actions cho Group Chat */}
          {currentConversation?.ConversationType === 'group' && (
            <div className="info-actions">
              <button onClick={() => setShowAddMemberModal(true)}>
                <UserPlus size={18} />
                <span>Thêm thành viên</span>
              </button>
              <button onClick={handleToggleMute} className={isMuted ? 'active' : ''}>
                {isMuted ? <BellOff size={18} /> : <Bell size={18} />}
                <span>{isMuted ? 'Bật thông báo' : 'Tắt thông báo'}</span>
              </button>
              <button onClick={() => setShowMessageSearch(!showMessageSearch)}>
                <Search size={18} /><span>Tìm kiếm</span>
              </button>
            </div>
          )}

          {/* Message Search */}
          {showMessageSearch && (
            <div className="message-search-box">
              <div className="search-input-wrapper">
                <Search size={16} />
                <input
                  type="text"
                  placeholder="Tìm kiếm tin nhắn..."
                  value={messageSearchQuery}
                  onChange={(e) => handleMessageSearch(e.target.value)}
                  autoFocus
                />
              </div>
              {searchResults.length > 0 && (
                <div className="search-results-list">
                  {searchResults.map(msg => (
                    <div key={msg.MessageId} className="search-result-item" onClick={() => scrollToMessage(msg.MessageId)}>
                      <p>{msg.Content.length > 50 ? msg.Content.substring(0, 50) + '...' : msg.Content}</p>
                      <span>{formatTime(msg.CreatedAt)}</span>
                    </div>
                  ))}
                </div>
              )}
              {messageSearchQuery && searchResults.length === 0 && (
                <p className="no-search-results">Không tìm thấy tin nhắn</p>
              )}
            </div>
          )}

          <div className="info-sections">
            {/* Group Members Section - chỉ hiện cho group */}
            {currentConversation?.ConversationType === 'group' && (
              <div className="info-section">
                <button className="section-header" onClick={() => toggleSection('members')}>
                  <span>Thành viên nhóm ({groupMembers.length})</span>
                  {expandedSections.members ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                </button>
                {expandedSections.members && (
                  <div className="section-content members-list">
                    {groupMembers.map(member => (
                      <div key={member.UserId} className="member-item">
                        <img src={getAvatarUrl(member)} alt="" />
                        <div className="member-info">
                          <span className="member-name">{member.FullName}</span>
                          {member.Role === 'admin' && <span className="admin-badge">Admin</span>}
                        </div>
                        {member.IsOnline && <span className="online-dot-small"></span>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="info-section">
              <button className="section-header" onClick={() => toggleSection('info')}>
                <span>Thông tin về đoạn chat</span>
                {expandedSections.info ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
              </button>
            </div>

            {/* Tùy chỉnh - chỉ cho private chat */}
            {currentConversation?.ConversationType !== 'group' && (
              <div className="info-section">
                <button className="section-header" onClick={() => toggleSection('customize')}>
                  <span>Tùy chỉnh đoạn chat</span>
                  {expandedSections.customize ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                </button>
                {expandedSections.customize && (
                  <div className="section-content">
                    <button onClick={() => { setNickname(otherUser?.Nickname || ''); setShowNicknameModal(true) }}>
                      <Edit3 size={16} /> Đặt biệt danh
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Group Actions - Leave Group */}
            {currentConversation?.ConversationType === 'group' && (
              <div className="info-section">
                <button className="section-header" onClick={() => toggleSection('groupActions')}>
                  <span>Hành động nhóm</span>
                  {expandedSections.groupActions ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                </button>
                {expandedSections.groupActions && (
                  <div className="section-content danger-section">
                    <button onClick={handleLeaveGroup}>
                      <LogOut size={16} /> Rời khỏi nhóm
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="info-section">
              <button className="section-header" onClick={() => toggleSection('media')}>
                <span>File phương tiện & file</span>
                {expandedSections.media ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
              </button>
              {expandedSections.media && (
                <div className="section-content">
                  <div className="media-subsection">
                    <button><ImageIcon size={16} /> File phương tiện ({sharedMedia.length})</button>
                    {sharedMedia.length > 0 ? (
                      <div className="media-grid">
                        {sharedMedia.slice(0, 9).map(m => (
                          m.MediaType === 'video' ? (
                            <div key={m.MediaId} className="media-grid-item video-item">
                              <video src={`${getServerUrl()}${m.MediaUrl}`} />
                              <span className="video-icon">▶</span>
                            </div>
                          ) : (
                            <img key={m.MediaId} src={`${getServerUrl()}${m.MediaUrl}`} alt="" onClick={() => window.open(`${getServerUrl()}${m.MediaUrl}`, '_blank', 'noopener,noreferrer')} />
                          )
                        ))}
                      </div>
                    ) : (
                      <p className="no-media-text">Chưa có file phương tiện</p>
                    )}
                  </div>
                  <div className="media-subsection">
                    <button><File size={16} /> File ({sharedFiles.length})</button>
                    {sharedFiles.length > 0 ? (
                      sharedFiles.slice(0, 5).map(f => (
                        <a key={f.MediaId} href={`${getServerUrl()}${f.MediaUrl}`} target="_blank" rel="noopener noreferrer" className="file-link">
                          <FileText size={16} /> 
                          <span>{f.FileName?.split('/').pop() || 'Tệp đính kèm'}</span>
                        </a>
                      ))
                    ) : (
                      <p className="no-media-text">Chưa có file</p>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="info-section">
              <button className="section-header" onClick={() => toggleSection('privacy')}>
                <span>Quyền riêng tư & hỗ trợ</span>
                {expandedSections.privacy ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
              </button>
              {expandedSections.privacy && (
                <div className="section-content danger-section">
                  <button onClick={handleBlockUser}><Ban size={16} /> Chặn</button>
                  <button onClick={handleDeleteChat}><Trash2 size={16} /> Xóa đoạn chat</button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Nickname Modal */}
      {showNicknameModal && (
        <div className="modal-overlay" onClick={() => setShowNicknameModal(false)}>
          <div ref={nicknameDialogRef} className="nickname-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Đặt biệt danh" tabIndex={-1}>
            <h3>Đặt biệt danh</h3>
            <input
              type="text"
              placeholder="Nhập biệt danh..."
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              autoFocus
            />
            <div className="modal-actions">
              <button onClick={() => setShowNicknameModal(false)}>Hủy</button>
              <button className="primary" onClick={handleSetNickname}>Lưu</button>
            </div>
          </div>
        </div>
      )}

      {/* Create Group Modal */}
      {showCreateGroup && (
        <CreateGroupModal
          onClose={() => setShowCreateGroup(false)}
          onGroupCreated={(conversationId) => {
            fetchConversations()
            navigate(`/messages/${conversationId}`)
          }}
        />
      )}

      {/* Message Context Menu */}
      {showMessageMenu && selectedMessage && (
        <div className="message-menu-overlay" onClick={() => setShowMessageMenu(false)}>
          <div 
            className="message-menu"
            role="menu"
            style={{ top: menuPosition.y, left: menuPosition.x }}
            onClick={e => e.stopPropagation()}
          >
            <button onClick={handleReply} role="menuitem">
              <ArrowLeft size={16} /> Trả lời
            </button>
            <button onClick={handleCopy} role="menuitem">
              <FileText size={16} /> Sao chép
            </button>
            <button onClick={handleForward} role="menuitem">
              <Send size={16} /> Chuyển tiếp
            </button>
            {selectedMessage.UserId === user?.UserId && (
              <>
                <button onClick={handleEdit} role="menuitem">
                  <Edit3 size={16} /> Chỉnh sửa
                </button>
                <button onClick={() => handleDelete(true)} className="danger" role="menuitem">
                  <Trash2 size={16} /> Xóa cho mọi người
                </button>
              </>
            )}
            <button onClick={() => handleDelete(false)} role="menuitem">
              <Trash2 size={16} /> Xóa phía tôi
            </button>
          </div>
        </div>
      )}

      {/* Reaction Picker */}
      {showReactionPicker && (
        <div className="reaction-picker-overlay" onClick={() => setShowReactionPicker(null)}>
          <div className="reaction-picker" onClick={e => e.stopPropagation()} role="menu" aria-label="Chọn cảm xúc">
            {reactionEmojis.map(r => (
              <button key={r.type} onClick={() => handleReact(r.type)} role="menuitem" aria-label={r.type}>
                {r.emoji}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Forward Modal */}
      {showForwardModal && (
        <div className="modal-overlay" onClick={() => setShowForwardModal(false)}>
          <div ref={forwardDialogRef} className="forward-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Chuyển tiếp tin nhắn" tabIndex={-1}>
            <h3>Chuyển tiếp tin nhắn</h3>
            <div className="forward-list">
              {conversations.map(conv => (
                <div 
                  key={conv.ConversationId} 
                  className="forward-item"
                  onClick={() => forwardToConversation(conv.ConversationId)}
                >
                  <img src={getAvatarUrl(conv)} alt="" />
                  <span>{conv.FullName || conv.GroupName}</span>
                </div>
              ))}
            </div>
            <button className="cancel-btn" onClick={() => setShowForwardModal(false)}>Hủy</button>
          </div>
        </div>
      )}

      {/* Add Member Modal */}
      {showAddMemberModal && (
        <div className="modal-overlay" onClick={() => { setShowAddMemberModal(false); setSelectedNewMembers([]); setAddMemberSearch(''); setAddMemberResults([]) }}>
          <div ref={addMemberDialogRef} className="add-member-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Thêm thành viên" tabIndex={-1}>
            <h3>Thêm thành viên</h3>
            <div className="add-member-search">
              <Search size={16} />
              <input
                type="text"
                placeholder="Tìm kiếm người dùng..."
                value={addMemberSearch}
                onChange={(e) => handleSearchAddMember(e.target.value)}
                autoFocus
              />
            </div>
            
            {selectedNewMembers.length > 0 && (
              <div className="selected-members-preview">
                {selectedNewMembers.map(u => (
                  <span key={u.UserId} className="selected-member-tag">
                    {u.FullName}
                    <button onClick={() => toggleSelectNewMember(u)}><X size={12} /></button>
                  </span>
                ))}
              </div>
            )}

            <div className="add-member-list">
              {addMemberResults.map(user => (
                <div 
                  key={user.UserId} 
                  className={`add-member-item ${selectedNewMembers.find(u => u.UserId === user.UserId) ? 'selected' : ''}`}
                  onClick={() => toggleSelectNewMember(user)}
                >
                  <img src={getAvatarUrl(user)} alt="" />
                  <div className="user-info">
                    <h4>{user.FullName}</h4>
                    <span>@{user.Username}</span>
                  </div>
                  <div className="check-icon">
                    {selectedNewMembers.find(u => u.UserId === user.UserId) && '✓'}
                  </div>
                </div>
              ))}
              {addMemberSearch && addMemberResults.length === 0 && (
                <p className="no-search-results">Không tìm thấy người dùng</p>
              )}
            </div>

            <div className="add-member-actions">
              <button className="cancel-btn" onClick={() => { setShowAddMemberModal(false); setSelectedNewMembers([]); setAddMemberSearch(''); setAddMemberResults([]) }}>Hủy</button>
              <button className="add-btn" onClick={confirmAddMembers} disabled={selectedNewMembers.length === 0}>
                Thêm ({selectedNewMembers.length})
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default Messages
