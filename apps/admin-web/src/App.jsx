import React, { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import { hasAnyPermission, hasPermission, isSuperAdmin } from './utils/permissions';

const Login = lazy(() => import('./pages/Login'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Users = lazy(() => import('./pages/Users'));
const UserDetail = lazy(() => import('./pages/UserDetail'));
const Posts = lazy(() => import('./pages/Posts'));
const PostDetail = lazy(() => import('./pages/PostDetail'));
const Reports = lazy(() => import('./pages/Reports'));
const ReportDetail = lazy(() => import('./pages/ReportDetail'));
const Settings = lazy(() => import('./pages/Settings'));
const Finance = lazy(() => import('./pages/Finance'));
const Ads = lazy(() => import('./pages/Ads'));

const PrivateRoute = ({ children, permission, anyPermission, superAdmin = false }) => {
  const { admin, loading } = useAuth();
  
  if (loading) return <div className="loading">Đang tải...</div>;
  if (!admin) return <Navigate to="/login" />;

  const allowed = superAdmin
    ? isSuperAdmin(admin)
    : anyPermission
      ? hasAnyPermission(admin, anyPermission)
      : permission
        ? hasPermission(admin, permission)
        : true;

  if (!allowed) {
    return (
      <Layout>
        <div className="error-message" role="alert">
          Bạn không có quyền truy cập chức năng này.
        </div>
      </Layout>
    );
  }
  
  return <Layout>{children}</Layout>;
};

const App = () => {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Suspense fallback={<div className="loading">Đang tải...</div>}>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/" element={<PrivateRoute><Dashboard /></PrivateRoute>} />
            <Route path="/users" element={<PrivateRoute permission="manage_users"><Users /></PrivateRoute>} />
            <Route path="/users/:id" element={<PrivateRoute permission="manage_users"><UserDetail /></PrivateRoute>} />
            <Route path="/posts" element={<PrivateRoute permission="delete_posts"><Posts /></PrivateRoute>} />
            <Route path="/posts/:id" element={<PrivateRoute permission="delete_posts"><PostDetail /></PrivateRoute>} />
            <Route path="/reports" element={<PrivateRoute permission="manage_reports"><Reports /></PrivateRoute>} />
            <Route path="/reports/:id" element={<PrivateRoute permission="manage_reports"><ReportDetail /></PrivateRoute>} />
            <Route path="/finance" element={<PrivateRoute permission="manage_finance"><Finance /></PrivateRoute>} />
            <Route path="/ads" element={<PrivateRoute permission="manage_ads"><Ads /></PrivateRoute>} />
            <Route
              path="/settings"
              element={(
                <PrivateRoute anyPermission={['manage_settings', 'send_notifications']}>
                  <Settings />
                </PrivateRoute>
              )}
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  );
};

export default App;
