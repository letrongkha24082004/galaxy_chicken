import React, { useState, useEffect, useRef, useCallback } from 'react';
import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { hasAnyPermission, hasPermission } from '../utils/permissions';
import './Layout.css';

const Layout = ({ children }) => {
  const { admin, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  
  // Theme state
  const [isDarkMode, setIsDarkMode] = useState(true);
  const [logoSliderPosition, setLogoSliderPosition] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef({ startX: 0, isDragging: false });
  
  // Logo interaction
  const [chickenMood, setChickenMood] = useState('normal');
  const [chickenMessage, setChickenMessage] = useState('');
  const [clickCount, setClickCount] = useState(0);
  const [isAnimating, setIsAnimating] = useState(false);

  const greetings = [
    'Chào Admin! 🐔',
    'Hệ thống hoạt động tốt! ✨',
    'Cùng quản lý Galaxy nào! 🌟',
    'Bạn thật tuyệt vời! 💖',
    'Cục cục cục! 🎵',
  ];

  // Theme toggle handlers
  const handleDragStart = (e) => {
    if (isAnimating) return;
    e.preventDefault();
    e.stopPropagation();
    const clientX = e.type === 'touchstart' ? e.touches[0].clientX : e.clientX;
    dragRef.current = { startX: clientX, startPos: logoSliderPosition, isDragging: true };
    setIsDragging(true);
  };

  const handleDragMove = useCallback((e) => {
    if (!dragRef.current.isDragging) return;
    const clientX = e.type === 'touchmove' ? e.touches[0].clientX : e.clientX;
    const diff = clientX - dragRef.current.startX;
    const newPosition = Math.max(0, Math.min(140, dragRef.current.startPos + diff));
    setLogoSliderPosition(newPosition);
  }, []);

  const handleDragEnd = useCallback(() => {
    if (!dragRef.current.isDragging) return;
    dragRef.current.isDragging = false;
    setIsDragging(false);
    
    setLogoSliderPosition(prev => {
      if (prev > 70) {
        setIsDarkMode(false);
        document.documentElement.setAttribute('data-theme', 'light');
        localStorage.setItem('admin-theme', 'light');
        return 140;
      } else {
        setIsDarkMode(true);
        document.documentElement.setAttribute('data-theme', 'dark');
        localStorage.setItem('admin-theme', 'dark');
        return 0;
      }
    });
  }, []);

  useEffect(() => {
    const onMouseMove = (e) => handleDragMove(e);
    const onMouseUp = () => handleDragEnd();
    if (isDragging) {
      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
      document.addEventListener('touchmove', onMouseMove);
      document.addEventListener('touchend', onMouseUp);
    }
    return () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('touchmove', onMouseMove);
      document.removeEventListener('touchend', onMouseUp);
    };
  }, [isDragging, handleDragMove, handleDragEnd]);

  useEffect(() => {
    const savedTheme = localStorage.getItem('admin-theme');
    if (savedTheme === 'light') {
      setIsDarkMode(false);
      setLogoSliderPosition(140);
      document.documentElement.setAttribute('data-theme', 'light');
    }
  }, []);

  useEffect(() => {
    if (clickCount > 0) {
      const timeout = setTimeout(() => setClickCount(0), 3000);
      return () => clearTimeout(timeout);
    }
  }, [clickCount]);

  useEffect(() => {
    setIsSidebarOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!isSidebarOpen) return undefined;

    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setIsSidebarOpen(false);
    };

    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [isSidebarOpen]);

  const handleLogoClick = () => {
    setIsAnimating(true);
    setClickCount(prev => prev + 1);
    setChickenMood('happy');
    setChickenMessage(greetings[Math.floor(Math.random() * greetings.length)]);
    setTimeout(() => {
      setChickenMood('normal');
      setChickenMessage('');
      setIsAnimating(false);
    }, 2500);
  };

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const menuItems = [
    { icon: '📊', label: 'Dashboard', path: '/', end: true },
    { icon: '👥', label: 'Người dùng', path: '/users', permission: 'manage_users' },
    { icon: '📝', label: 'Bài viết', path: '/posts', permission: 'delete_posts' },
    { icon: '🚨', label: 'Kiểm duyệt', path: '/reports', permission: 'manage_reports' },
    { icon: '💰', label: 'Tài chính', path: '/finance', permission: 'manage_finance' },
    { icon: '📢', label: 'Quảng cáo', path: '/ads', permission: 'manage_ads' },
    {
      icon: '⚙️',
      label: 'Cài đặt',
      path: '/settings',
      anyPermission: ['manage_settings', 'send_notifications']
    },
  ].filter((item) => (
    item.permission
      ? hasPermission(admin, item.permission)
      : item.anyPermission
        ? hasAnyPermission(admin, item.anyPermission)
        : true
  ));

  return (
    <div className={`admin-layout ${isDarkMode ? 'dark-mode' : 'light-mode'}`}>
      <a className="admin-skip-link" href="#admin-main-content">Bỏ qua menu</a>

      <header className="admin-mobile-header">
        <button
          type="button"
          className="admin-menu-toggle"
          onClick={() => setIsSidebarOpen(true)}
          aria-label="Mở menu quản trị"
          aria-expanded={isSidebarOpen}
          aria-controls="admin-sidebar"
        >
          <span />
          <span />
          <span />
        </button>
        <button type="button" className="admin-mobile-brand" onClick={() => navigate('/')}>
          <strong>Galaxy Chicken</strong>
          <small>Admin</small>
        </button>
        <span className="admin-mobile-avatar" aria-hidden="true">👤</span>
      </header>

      {isSidebarOpen && (
        <button
          type="button"
          className="admin-sidebar-overlay"
          onClick={() => setIsSidebarOpen(false)}
          aria-label="Đóng menu quản trị"
        />
      )}

      <aside id="admin-sidebar" className={`sidebar ${isSidebarOpen ? 'mobile-open' : ''}`}>
        <button
          type="button"
          className="admin-sidebar-close"
          onClick={() => setIsSidebarOpen(false)}
          aria-label="Đóng menu"
        >
          ×
        </button>
        <div className="logo-header">
          <h1 className="app-name" onClick={() => navigate('/')}>Galaxy Chicken</h1>
          <p className="app-subtitle">Admin Dashboard</p>
          
          <div className="theme-slider-track">
            <div className="theme-icon left">🌙</div>
            <div 
              className={`logo-slider ${chickenMood} ${isDragging ? 'dragging' : ''}`}
              style={{ '--logo-position': `${logoSliderPosition}px` }}
              onMouseDown={handleDragStart}
              onTouchStart={handleDragStart}
              onClick={!isDragging ? handleLogoClick : undefined}
            >
              <span className="logo-icon">🐔</span>
            </div>
            <div className="theme-icon right">☀️</div>
          </div>
          
          {chickenMessage && (
            <div className="chicken-speech-bubble">
              <span>{chickenMessage}</span>
            </div>
          )}
        </div>

        <nav className="nav-menu">
          {menuItems.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.end}
              className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
              onClick={() => setIsSidebarOpen(false)}
            >
              <span className="nav-icon">{item.icon}</span>
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="admin-info">
            <span className="admin-avatar">👤</span>
            <div className="admin-details">
              <p className="admin-name">{admin?.fullName || 'Admin'}</p>
              <p className="admin-role">{admin?.role || 'Administrator'}</p>
            </div>
          </div>
          <button className="logout-btn" onClick={handleLogout}>
            🚪 Đăng xuất
          </button>
        </div>
      </aside>

      <main id="admin-main-content" className="main-content">
        {children}
      </main>
    </div>
  );
};

export default Layout;
