import { useState, useEffect, useRef } from 'react'
import { Phone, PhoneOff, Video, VideoOff, Mic, MicOff, X } from 'lucide-react'
import { getServerUrl } from '../../utils/url'
import useAccessibleDialog from '../../hooks/useAccessibleDialog'
import './VideoCall.css'

const configuredTurnServer = import.meta.env.VITE_TURN_URL
  ? [{
      urls: import.meta.env.VITE_TURN_URL.split(',').map((url) => url.trim()).filter(Boolean),
      username: import.meta.env.VITE_TURN_USERNAME || '',
      credential: import.meta.env.VITE_TURN_CREDENTIAL || ''
    }]
  : []
const hasConfiguredTurnServer = configuredTurnServer.length > 0

// STUN hỗ trợ kết nối trực tiếp. Môi trường production nên cấu hình TURN riêng.
const ICE_SERVERS = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:global.stun.twilio.com:3478' },
    ...configuredTurnServer
  ],
  iceCandidatePoolSize: 10
}

const waitForIceGathering = (peerConnection, timeoutMs = 5000) => {
  if (peerConnection.iceGatheringState === 'complete') return Promise.resolve(true)

  return new Promise((resolve) => {
    let timeoutId
    const finish = (completed) => {
      peerConnection.removeEventListener('icegatheringstatechange', handleStateChange)
      window.clearTimeout(timeoutId)
      resolve(completed)
    }
    const handleStateChange = () => {
      if (peerConnection.iceGatheringState === 'complete') finish(true)
    }

    peerConnection.addEventListener('icegatheringstatechange', handleStateChange)
    timeoutId = window.setTimeout(() => finish(false), timeoutMs)
  })
}

function VideoCall({
  socket,
  user,
  otherUser,
  callType,
  isIncoming,
  incomingSignal,
  queuedIceCandidatesRef,
  onSignalingReady,
  autoAccept = false,
  onClose
}) {
  const dialogRef = useAccessibleDialog(true, onClose)
  const [callStatus, setCallStatus] = useState(isIncoming ? 'incoming' : 'calling')
  const [isMuted, setIsMuted] = useState(false)
  const [isVideoOff, setIsVideoOff] = useState(callType === 'audio')
  const [callDuration, setCallDuration] = useState(0)
  const [connectionInfo, setConnectionInfo] = useState('')
  
  const localVideoRef = useRef(null)
  const remoteVideoRef = useRef(null)
  const remoteAudioRef = useRef(null)
  const peerConnectionRef = useRef(null)
  const localStreamRef = useRef(null)
  const remoteStreamRef = useRef(null)
  const timerRef = useRef(null)
  const candidateFlushTimerRef = useRef(null)
  const callStartedRef = useRef(false)
  const pendingCandidatesRef = useRef([])
  const localCandidatesRef = useRef([])
  const canSendLocalCandidatesRef = useRef(false)
  const autoAcceptStartedRef = useRef(false)

  const sendIceCandidate = (candidate) => {
    socket.emit('ice_candidate', {
      receiverId: otherUser.UserId,
      candidate
    })
  }

  const flushLocalIceCandidates = () => {
    canSendLocalCandidatesRef.current = true
    localCandidatesRef.current.splice(0).forEach(sendIceCandidate)
  }

  useEffect(() => {
    console.log('📞 VideoCall mounted:', { isIncoming, callType, otherUser: otherUser?.UserId })
    
    socket.on('call_failed', handleCallFailed)
    socket.on('call_answered', handleCallAnswered)
    socket.on('call_rejected', handleCallRejected)
    socket.on('call_ended', handleCallEnded)
    socket.on('ice_candidate', handleIceCandidate)
    if (queuedIceCandidatesRef?.current?.length) {
      pendingCandidatesRef.current.push(...queuedIceCandidatesRef.current.splice(0))
    }
    onSignalingReady?.()

    if (isIncoming) {
      console.log('⏳ Waiting for user to accept incoming call')
    } else if (!callStartedRef.current) {
      callStartedRef.current = true
      startCall()
    }

    return () => {
      cleanup()
      socket.off('call_failed', handleCallFailed)
      socket.off('call_answered', handleCallAnswered)
      socket.off('call_rejected', handleCallRejected)
      socket.off('call_ended', handleCallEnded)
      socket.off('ice_candidate', handleIceCandidate)
    }
  }, [])

  const handleCallFailed = (data) => {
    console.log('❌ Call failed:', data)
    alert('Cuộc gọi thất bại: ' + (data.reason === 'user_offline' ? 'Người dùng offline' : data.reason))
    onClose()
  }

  const setupPeerConnection = (stream) => {
    const pc = new RTCPeerConnection(ICE_SERVERS)
    peerConnectionRef.current = pc

    // Add local tracks
    stream.getTracks().forEach(track => {
      console.log('➕ Adding local track:', track.kind)
      pc.addTrack(track, stream)
    })

    // Connection state monitoring
    pc.onconnectionstatechange = () => {
      console.log('🔗 Connection state:', pc.connectionState)
      setConnectionInfo(`Connection: ${pc.connectionState}`)
      
      if (pc.connectionState === 'connected') {
        setCallStatus('connected')
        if (!timerRef.current) startTimer()
      } else if (pc.connectionState === 'failed') {
        console.log('❌ Connection failed, attempting restart...')
        if (!hasConfiguredTurnServer) {
          setConnectionInfo('Không thể kết nối trực tiếp. Hệ thống chưa được cấu hình máy chủ TURN.')
        }
        pc.restartIce()
      } else if (pc.connectionState === 'disconnected') {
        setConnectionInfo('Đang kết nối lại...')
      }
    }
    
    pc.oniceconnectionstatechange = () => {
      console.log('🧊 ICE state:', pc.iceConnectionState)
      if (pc.iceConnectionState === 'failed') {
        console.log('🔄 ICE failed, restarting...')
        pc.restartIce()
      }
    }

    pc.onicegatheringstatechange = () => {
      console.log('📡 ICE gathering state:', pc.iceGatheringState)
    }

    // ICE candidates
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        console.log('📤 Sending ICE candidate:', event.candidate.type)
        const candidate = event.candidate.toJSON?.() || event.candidate
        if (canSendLocalCandidatesRef.current) {
          sendIceCandidate(candidate)
        } else {
          localCandidatesRef.current.push(candidate)
        }
      }
    }

    // Remote tracks - QUAN TRỌNG
    pc.ontrack = (event) => {
      console.log('📥 Received remote track:', event.track.kind, 'streams:', event.streams.length)
      
      if (event.streams && event.streams[0]) {
        remoteStreamRef.current = event.streams[0]
        
        // Set video element
        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = event.streams[0]
          remoteVideoRef.current.play().catch(e => console.log('Video play error:', e))
        }
        
        // Set audio element (for audio calls or as backup)
        if (remoteAudioRef.current) {
          remoteAudioRef.current.srcObject = event.streams[0]
          remoteAudioRef.current.play().catch(e => console.log('Audio play error:', e))
        }
      }
    }

    return pc
  }

  const startCall = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Camera và microphone cần kết nối HTTPS trên điện thoại')
      }

      console.log('🚀 Starting call...')
      setConnectionInfo('Đang khởi tạo...')
      
      // Stop existing stream
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach(track => track.stop())
      }
      
      // Get media
      const constraints = {
        video: callType === 'video' ? { 
          width: { ideal: 1280 }, 
          height: { ideal: 720 },
          facingMode: 'user'
        } : false,
        audio: { 
          echoCancellation: true, 
          noiseSuppression: true, 
          autoGainControl: true 
        }
      }
      
      console.log('📹 Requesting media with constraints:', constraints)
      const stream = await navigator.mediaDevices.getUserMedia(constraints)
      console.log('✅ Got local stream:', stream.getTracks().map(t => `${t.kind}:${t.enabled}`))
      
      localStreamRef.current = stream
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream
      }

      // Setup peer connection
      const pc = setupPeerConnection(stream)
      setConnectionInfo('Đang tạo offer...')

      // Create and send offer
      const offer = await pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: callType === 'video'
      })
      await pc.setLocalDescription(offer)
      const gatheringCompleted = await waitForIceGathering(pc)
      console.log('📤 Sending offer to:', otherUser.UserId)

      // Candidates gathered so far are embedded in pc.localDescription.
      localCandidatesRef.current = []
      socket.emit('call_user', {
        receiverId: otherUser.UserId,
        callerId: user.UserId,
        callerName: user.FullName,
        callerAvatar: user.Avatar,
        callType: callType,
        signal: pc.localDescription?.toJSON?.() || pc.localDescription || offer
      })
      if (gatheringCompleted) {
        canSendLocalCandidatesRef.current = true
      } else {
        // Give the server time to authorize/register the call before trickling late candidates.
        candidateFlushTimerRef.current = window.setTimeout(flushLocalIceCandidates, 1000)
      }

      setCallStatus('calling')
      setConnectionInfo('Đang chờ trả lời...')
    } catch (error) {
      console.error('❌ Error starting call:', error)
      alert('Không thể truy cập camera/microphone: ' + error.message)
      onClose()
    }
  }

  const acceptCall = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Camera và microphone cần kết nối HTTPS trên điện thoại')
      }

      console.log('📞 Accepting call...')
      setCallStatus('connecting')
      setConnectionInfo('Đang kết nối...')
      
      // Stop existing stream
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach(track => track.stop())
      }
      
      // Get media
      const constraints = {
        video: callType === 'video' ? { 
          width: { ideal: 1280 }, 
          height: { ideal: 720 },
          facingMode: 'user'
        } : false,
        audio: { 
          echoCancellation: true, 
          noiseSuppression: true, 
          autoGainControl: true 
        }
      }
      
      const stream = await navigator.mediaDevices.getUserMedia(constraints)
      console.log('✅ Got local stream:', stream.getTracks().map(t => `${t.kind}:${t.enabled}`))
      
      localStreamRef.current = stream
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream
      }

      // Setup peer connection
      const pc = setupPeerConnection(stream)

      // Set remote description from incoming signal
      const signalData = incomingSignal?.signal || incomingSignal
      console.log('📥 Setting remote description from signal')
      await pc.setRemoteDescription(new RTCSessionDescription(signalData))
      
      // Process pending ICE candidates
      console.log('🧊 Processing', pendingCandidatesRef.current.length, 'pending ICE candidates')
      for (const candidate of pendingCandidatesRef.current) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(candidate))
        } catch (e) {
          console.log('ICE candidate error:', e)
        }
      }
      pendingCandidatesRef.current = []
      
      // Create and send answer
      const answer = await pc.createAnswer()
      await pc.setLocalDescription(answer)
      console.log('📤 Sending answer to:', otherUser.UserId)

      socket.emit('answer_call', {
        callerId: otherUser.UserId,
        answerId: user.UserId,
        signal: pc.localDescription?.toJSON?.() || pc.localDescription || answer
      })
      flushLocalIceCandidates()

      setConnectionInfo('Đang thiết lập kết nối...')
    } catch (error) {
      console.error('❌ Error accepting call:', error)
      alert('Không thể nhận cuộc gọi: ' + error.message)
      rejectCall()
    }
  }

  useEffect(() => {
    if (!isIncoming || !autoAccept || autoAcceptStartedRef.current) return
    autoAcceptStartedRef.current = true
    void acceptCall()
  }, [autoAccept, isIncoming])

  const rejectCall = () => {
    console.log('🚫 Rejecting call')
    socket.emit('reject_call', {
      callerId: otherUser.UserId,
      reason: 'rejected'
    })
    onClose()
  }

  const handleCallAnswered = async ({ signal }) => {
    try {
      console.log('📞 Call answered, setting remote description')
      setConnectionInfo('Đang thiết lập kết nối...')
      
      if (peerConnectionRef.current) {
        await peerConnectionRef.current.setRemoteDescription(new RTCSessionDescription(signal))
        
        // Process pending ICE candidates
        console.log('🧊 Processing', pendingCandidatesRef.current.length, 'pending ICE candidates')
        for (const candidate of pendingCandidatesRef.current) {
          try {
            await peerConnectionRef.current.addIceCandidate(new RTCIceCandidate(candidate))
          } catch (e) {
            console.log('ICE candidate error:', e)
          }
        }
        pendingCandidatesRef.current = []
      }
    } catch (error) {
      console.error('❌ Error handling answer:', error)
    }
  }

  const handleCallRejected = () => {
    console.log('🚫 Call rejected')
    setCallStatus('rejected')
    setTimeout(() => onClose(), 2000)
  }

  const handleCallEnded = () => {
    console.log('📴 Call ended')
    setCallStatus('ended')
    cleanup()
    setTimeout(() => onClose(), 1500)
  }

  const handleIceCandidate = async ({ candidate }) => {
    try {
      if (candidate) {
        console.log('📥 Received ICE candidate')
        if (peerConnectionRef.current?.remoteDescription) {
          await peerConnectionRef.current.addIceCandidate(new RTCIceCandidate(candidate))
        } else {
          console.log('⏳ Queuing ICE candidate (no remote description yet)')
          pendingCandidatesRef.current.push(candidate)
        }
      }
    } catch (error) {
      console.error('❌ ICE candidate error:', error)
    }
  }

  const endCall = () => {
    console.log('📴 Ending call')
    socket.emit('end_call', { userId: otherUser.UserId })
    cleanup()
    onClose()
  }

  const cleanup = () => {
    console.log('🧹 Cleaning up...')
    if (timerRef.current) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
    if (candidateFlushTimerRef.current) {
      window.clearTimeout(candidateFlushTimerRef.current)
      candidateFlushTimerRef.current = null
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(track => {
        track.stop()
        console.log('⏹️ Stopped track:', track.kind)
      })
      localStreamRef.current = null
    }
    if (peerConnectionRef.current) {
      peerConnectionRef.current.close()
      peerConnectionRef.current = null
    }
    pendingCandidatesRef.current = []
    localCandidatesRef.current = []
    canSendLocalCandidatesRef.current = false
  }

  const startTimer = () => {
    if (timerRef.current) return
    timerRef.current = setInterval(() => {
      setCallDuration(prev => prev + 1)
    }, 1000)
  }

  const toggleMute = () => {
    if (localStreamRef.current) {
      const audioTrack = localStreamRef.current.getAudioTracks()[0]
      if (audioTrack) {
        audioTrack.enabled = !audioTrack.enabled
        setIsMuted(!audioTrack.enabled)
        console.log('🎤 Mic:', audioTrack.enabled ? 'ON' : 'OFF')
      }
    }
  }

  const toggleVideo = () => {
    if (localStreamRef.current) {
      const videoTrack = localStreamRef.current.getVideoTracks()[0]
      if (videoTrack) {
        videoTrack.enabled = !videoTrack.enabled
        setIsVideoOff(!videoTrack.enabled)
        console.log('📹 Video:', videoTrack.enabled ? 'ON' : 'OFF')
      }
    }
  }

  const formatDuration = (seconds) => {
    const mins = Math.floor(seconds / 60)
    const secs = seconds % 60
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
  }

  const getAvatarUrl = (userObj) => {
    if (userObj?.Avatar && userObj.Avatar !== 'default-avatar.png') {
      return `${getServerUrl()}/uploads/images/${userObj.Avatar}`
    }
    return `https://api.dicebear.com/7.x/avataaars/svg?seed=${userObj?.UserId || 'default'}`
  }

  return (
    <div className="video-call-overlay">
      <div ref={dialogRef} className={`video-call-container ${callType}`} role="dialog" aria-modal="true" aria-label={callType === 'video' ? 'Cuộc gọi video' : 'Cuộc gọi thoại'} tabIndex={-1}>
        {/* Remote Video/Audio */}
        <div className="remote-video-wrapper">
          {callType === 'video' ? (
            <video 
              ref={remoteVideoRef} 
              autoPlay 
              playsInline 
              className="remote-video"
              style={{ display: callStatus === 'connected' ? 'block' : 'none' }}
            />
          ) : null}
          
          {/* Hidden audio element for audio calls */}
          <audio ref={remoteAudioRef} autoPlay playsInline />
          
          {/* Avatar display when not connected or audio call */}
          {(callStatus !== 'connected' || callType === 'audio') && (
            <div className="avatar-display">
              <img src={getAvatarUrl(otherUser)} alt="" className="call-avatar" />
              <h3>{otherUser?.FullName}</h3>
              <p className="call-status-text">
                {callStatus === 'calling' && 'Đang gọi...'}
                {callStatus === 'incoming' && 'Cuộc gọi đến...'}
                {callStatus === 'connecting' && 'Đang kết nối...'}
                {callStatus === 'connected' && formatDuration(callDuration)}
                {callStatus === 'rejected' && 'Cuộc gọi bị từ chối'}
                {callStatus === 'ended' && 'Cuộc gọi đã kết thúc'}
              </p>
              {connectionInfo && callStatus !== 'connected' && (
                <p className="connection-info">{connectionInfo}</p>
              )}
              {!hasConfiguredTurnServer && callStatus !== 'connected' && (
                <p className="connection-info">
                  Cuộc gọi có thể không kết nối được trên một số mạng vì máy chủ TURN chưa được cấu hình.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Local Video (for video calls) */}
        {callType === 'video' && (
          <div className="local-video-wrapper">
            <video 
              ref={localVideoRef} 
              autoPlay 
              playsInline 
              muted 
              className="local-video" 
            />
          </div>
        )}

        {/* Call Duration (video call connected) */}
        {callStatus === 'connected' && callType === 'video' && (
          <div className="call-duration">{formatDuration(callDuration)}</div>
        )}

        {/* Controls */}
        <div className="call-controls">
          {callStatus === 'incoming' ? (
            <>
              <button className="control-btn reject" onClick={rejectCall} aria-label="Từ chối cuộc gọi">
                <PhoneOff size={24} aria-hidden="true" />
              </button>
              <button className="control-btn accept" onClick={acceptCall} aria-label="Nhận cuộc gọi">
                <Phone size={24} aria-hidden="true" />
              </button>
            </>
          ) : callStatus === 'connected' ? (
            <>
              <button className={`control-btn ${isMuted ? 'active' : ''}`} onClick={toggleMute} aria-label={isMuted ? 'Bật micrô' : 'Tắt micrô'}>
                {isMuted ? <MicOff size={22} /> : <Mic size={22} />}
              </button>
              {callType === 'video' && (
                <button className={`control-btn ${isVideoOff ? 'active' : ''}`} onClick={toggleVideo} aria-label={isVideoOff ? 'Bật camera' : 'Tắt camera'}>
                  {isVideoOff ? <VideoOff size={22} /> : <Video size={22} />}
                </button>
              )}
              <button className="control-btn end" onClick={endCall} aria-label="Kết thúc cuộc gọi">
                <PhoneOff size={24} />
              </button>
            </>
          ) : (
            <button className="control-btn end" onClick={endCall} aria-label="Đóng cuộc gọi">
              <X size={24} />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export default VideoCall
