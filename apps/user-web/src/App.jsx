import { lazy, Suspense } from 'react'
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { SocketProvider } from './context/SocketContext'
import { ToastProvider } from './components/Toast/Toast'
import Layout from './components/Layout/Layout'
import useMobileViewport from './hooks/useMobileViewport'

const Home = lazy(() => import('./pages/Home'))
const Friends = lazy(() => import('./pages/Friends'))
const Notifications = lazy(() => import('./pages/Notifications'))
const Messages = lazy(() => import('./pages/Messages'))
const Settings = lazy(() => import('./pages/Settings'))
const Profile = lazy(() => import('./pages/Profile'))
const GalaxyVideo = lazy(() => import('./pages/GalaxyVideo'))
const AdsManager = lazy(() => import('./pages/AdsManager'))
const Wallet = lazy(() => import('./pages/Wallet'))
const Premium = lazy(() => import('./pages/Premium'))
const Login = lazy(() => import('./pages/Login'))
const Register = lazy(() => import('./pages/Register'))
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'))

function PrivateRoute({ children }) {
  const { user, loading, sessionExpired } = useAuth()
  
  if (loading) {
    return (
      <div className="loading-screen">
        <div className="loading-logo">
          <img src="/chicken.png" alt="Galaxy Chicken" style={{ width: '80px', height: '80px' }} />
        </div>
        <p>Đang tải...</p>
      </div>
    )
  }
  
  return user
    ? children
    : <Navigate to="/login" replace state={{ sessionExpired }} />
}

function PublicRoute({ children }) {
  const { user, loading } = useAuth()
  
  if (loading) {
    return (
      <div className="loading-screen">
        <div className="loading-logo">
          <img src="/chicken.png" alt="Galaxy Chicken" style={{ width: '80px', height: '80px' }} />
        </div>
        <p>Đang tải...</p>
      </div>
    )
  }
  
  return !user ? children : <Navigate to="/" />
}

function AppRoutes() {
  return (
    <Suspense fallback={<div className="loading-screen"><p>Đang tải...</p></div>}>
      <Routes>
        <Route path="/login" element={<PublicRoute><Login /></PublicRoute>} />
        <Route path="/register" element={<PublicRoute><Register /></PublicRoute>} />
        <Route path="/forgot-password" element={<PublicRoute><ForgotPassword /></PublicRoute>} />
        
        <Route path="/" element={<PrivateRoute><Layout /></PrivateRoute>}>
          <Route index element={<Home />} />
          <Route path="post/:postId" element={<Home />} />
          <Route path="videos" element={<GalaxyVideo />} />
          <Route path="videos/:videoId" element={<GalaxyVideo />} />
          <Route path="friends" element={<Friends />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="messages" element={<Messages />} />
          <Route path="messages/:conversationId" element={<Messages />} />
          <Route path="settings" element={<Settings />} />
          <Route path="profile/:userId" element={<Profile />} />
          <Route path="ads-manager" element={<AdsManager />} />
          <Route path="wallet" element={<Wallet />} />
          <Route path="premium" element={<Premium />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Suspense>
  )
}

function App() {
  useMobileViewport()

  return (
    <AuthProvider>
      <SocketProvider>
        <ToastProvider>
          <Router>
            <AppRoutes />
          </Router>
        </ToastProvider>
      </SocketProvider>
    </AuthProvider>
  )
}

export default App
