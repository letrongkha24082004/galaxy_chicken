import React, { useState, useEffect } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import Sidebar from '../Sidebar/Sidebar'
import Header from '../Header/Header'
import MobileNav from '../MobileNav/MobileNav'
import './Layout.css'

function Layout() {
  const location = useLocation()
  const isVideoPage = location.pathname === '/videos'

  return (
    <div className="layout">
      <Sidebar />
      <div className="main-content">
        {!isVideoPage && <Header />}
        <div className={`page-content ${isVideoPage ? 'no-header' : ''}`}>
          <Outlet />
        </div>
      </div>
      <MobileNav />
    </div>
  )
}

export default Layout
