import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, BarChart, Bar } from 'recharts';
import api from '../services/api';
import { getAvatarUrl, formatTime } from '../utils/url';

const Dashboard = () => {
  const [stats, setStats] = useState(null);
  const [growth, setGrowth] = useState(null);
  const [activities, setActivities] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchData();
    // Auto refresh mỗi 30s
    const interval = setInterval(fetchData, 30000);
    return () => clearInterval(interval);
  }, []);

  const fetchData = async () => {
    try {
      const [statsRes, growthRes, activitiesRes] = await Promise.all([
        api.get('/admin/dashboard/stats'),
        api.get('/admin/dashboard/growth'),
        api.get('/admin/dashboard/recent-activities')
      ]);
      setStats(statsRes.data);
      setGrowth(growthRes.data);
      setActivities(activitiesRes.data);
    } catch (error) {
      console.error('Dashboard error:', error);
    } finally {
      setLoading(false);
    }
  };

  if (loading) return <div className="loading">Đang tải...</div>;

  return (
    <div className="dashboard">
      <h1>📊 Dashboard</h1>

      {/* Real-time Metrics */}
      <div className="stats-grid">
        <div className="stat-card highlight">
          <div className="stat-icon">👥</div>
          <div className="stat-info">
            <span className="stat-value">{stats?.ccu || 0}</span>
            <span className="stat-label">Đang online (CCU)</span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">👤</div>
          <div className="stat-info">
            <span className="stat-value">{stats?.stats?.totalUsers || 0}</span>
            <span className="stat-label">Tổng người dùng</span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">📝</div>
          <div className="stat-info">
            <span className="stat-value">{stats?.stats?.totalPosts || 0}</span>
            <span className="stat-label">Tổng bài viết</span>
          </div>
        </div>
        <div className="stat-card warning">
          <div className="stat-icon">⚠️</div>
          <div className="stat-info">
            <span className="stat-value">{stats?.stats?.pendingReports || 0}</span>
            <span className="stat-label">Báo cáo chờ xử lý</span>
          </div>
        </div>
        <div className="stat-card success">
          <div className="stat-icon">✅</div>
          <div className="stat-info">
            <span className="stat-value">{stats?.stats?.verifiedUsers || 0}</span>
            <span className="stat-label">Đã xác minh</span>
          </div>
        </div>
        <div className="stat-card danger">
          <div className="stat-icon">🚫</div>
          <div className="stat-info">
            <span className="stat-value">{stats?.stats?.bannedUsers || 0}</span>
            <span className="stat-label">Đã khóa</span>
          </div>
        </div>
      </div>

      {/* Today Stats */}
      <div className="today-stats">
        <div className="today-card">
          <h4>Hôm nay</h4>
          <p><strong>{stats?.stats?.newUsersToday || 0}</strong> người dùng mới</p>
          <p><strong>{stats?.stats?.postsToday || 0}</strong> bài viết mới</p>
        </div>
        <div className="today-card">
          <h4>7 ngày qua</h4>
          <p><strong>{stats?.stats?.newUsersWeek || 0}</strong> người dùng mới</p>
          <p>Retention: <strong>{growth?.retentionRate || 0}%</strong></p>
        </div>
      </div>

      {/* Growth Charts */}
      <div className="charts-section">
        <div className="chart-card">
          <h3>📈 Tăng trưởng người dùng</h3>
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={growth?.userGrowth || []}>
              <CartesianGrid strokeDasharray="3 3" stroke="#333" />
              <XAxis dataKey="date" stroke="#888" tickFormatter={(v) => { const d = new Date(v); d.setHours(d.getHours() - 7); return d.toLocaleDateString('vi-VN', {day: '2-digit', month: '2-digit'}); }} />
              <YAxis stroke="#888" />
              <Tooltip contentStyle={{ background: '#1a1a2e', border: 'none' }} />
              <Line type="monotone" dataKey="newUsers" stroke="#4ade80" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>

        <div className="chart-card">
          <h3>📊 Hoạt động theo giờ</h3>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={stats?.hourlyActivity || []}>
              <CartesianGrid strokeDasharray="3 3" stroke="#333" />
              <XAxis dataKey="hour" stroke="#888" tickFormatter={(v) => `${v}h`} />
              <YAxis stroke="#888" />
              <Tooltip contentStyle={{ background: '#1a1a2e', border: 'none' }} />
              <Bar dataKey="count" fill="#60a5fa" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Recent Activities */}
      <div className="recent-section">
        <div className="recent-card">
          <h3>🚨 Báo cáo mới</h3>
          {activities?.recentReports?.length > 0 ? (
            <ul>
              {activities.recentReports.map(r => (
                <li key={r.ReportId}>
                  <Link to={`/reports/${r.ReportId}`}>
                    <strong>{r.ReporterName}</strong> báo cáo {r.ReportType}
                    <span className="time">{formatTime(r.CreatedAt)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="empty">Không có báo cáo mới</p>}
          <Link to="/reports" className="view-all">Xem tất cả →</Link>
        </div>

        <div className="recent-card">
          <h3>🔒 Khóa gần đây</h3>
          {activities?.recentBans?.length > 0 ? (
            <ul>
              {activities.recentBans.map(b => (
                <li key={b.ViolationId}>
                  <strong>{b.FullName}</strong> - {b.Penalty}
                  <span className="time">bởi {b.AdminName}</span>
                </li>
              ))}
            </ul>
          ) : <p className="empty">Chưa có</p>}
        </div>

        <div className="recent-card">
          <h3>👋 Người dùng mới</h3>
          {activities?.recentUsers?.length > 0 ? (
            <ul>
              {activities.recentUsers.map(u => (
                <li key={u.UserId}>
                  <Link to={`/users/${u.UserId}`}>
                    <img src={getAvatarUrl(u.Avatar, u.UserId)} alt="" />
                    <strong>{u.FullName}</strong>
                    <span className="time">{formatTime(u.CreatedAt)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="empty">Chưa có</p>}
          <Link to="/users" className="view-all">Xem tất cả →</Link>
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
