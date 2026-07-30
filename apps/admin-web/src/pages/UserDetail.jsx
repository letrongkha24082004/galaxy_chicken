import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api from '../services/api';
import { getAvatarUrl, formatDate, formatTime } from '../utils/url';

const UserDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('info');

  useEffect(() => {
    fetchUserDetail();
  }, [id]);

  const fetchUserDetail = async () => {
    try {
      const res = await api.get(`/admin/users/${id}`);
      setData(res.data);
    } catch (error) {
      console.error('Fetch user detail error:', error);
      alert('Không tìm thấy user');
      navigate('/users');
    } finally {
      setLoading(false);
    }
  };

  const handleBan = async () => {
    const reason = prompt('Lý do khóa:');
    if (!reason) return;
    const duration = prompt('Số ngày khóa (để trống = vĩnh viễn):');
    
    try {
      await api.post(`/admin/users/${id}/ban`, { reason, duration: duration ? parseInt(duration) : null });
      fetchUserDetail();
      alert('Đã khóa tài khoản');
    } catch (error) {
      alert('Lỗi: ' + error.response?.data?.message);
    }
  };

  const handleUnban = async () => {
    if (!confirm('Mở khóa tài khoản này?')) return;
    try {
      await api.post(`/admin/users/${id}/unban`);
      fetchUserDetail();
      alert('Đã mở khóa');
    } catch (error) {
      alert('Lỗi: ' + error.response?.data?.message);
    }
  };

  const handleForceLogout = async () => {
    if (!confirm('Buộc đăng xuất tất cả thiết bị?')) return;
    try {
      await api.post(`/admin/users/${id}/force-logout`);
      fetchUserDetail();
      alert('Đã buộc đăng xuất');
    } catch (error) {
      alert('Lỗi: ' + error.response?.data?.message);
    }
  };

  const handleResetPassword = async () => {
    if (!confirm(
      'Buộc người dùng đăng xuất và đặt lại mật khẩu qua email đã xác minh?'
    )) return;
    try {
      const res = await api.post(`/admin/users/${id}/reset-password`);
      alert(res.data.message);
    } catch (error) {
      alert('Lỗi: ' + error.response?.data?.message);
    }
  };

  const handleVerify = async () => {
    try {
      await api.post(`/admin/users/${id}/verify`, { verified: !data.user.IsVerified });
      fetchUserDetail();
      alert(data.user.IsVerified ? 'Đã gỡ tích xanh' : 'Đã cấp tích xanh');
    } catch (error) {
      alert('Lỗi: ' + error.response?.data?.message);
    }
  };

  if (loading) return <div className="loading">Đang tải...</div>;
  if (!data) return null;

  const { user, loginHistory, violations, reports } = data;

  return (
    <div className="user-detail-page">
      <button onClick={() => navigate('/users')} className="back-btn">← Quay lại</button>

      {/* User Header */}
      <div className="user-header">
        <img 
          src={getAvatarUrl(user.Avatar, user.UserId)} 
          alt="" 
          className="user-avatar-large"
        />
        <div className="user-info">
          <h1>
            {user.FullName} 
            {user.IsVerified && <span className="verified-badge">✅</span>}
            {!user.IsActive && <span className="banned-badge">🔴 Đã khóa</span>}
          </h1>
          <p className="username">@{user.Username}</p>
          <p className="email">{user.Email}</p>
          {user.Phone && <p className="phone">📱 {user.Phone}</p>}
          <div className="user-stats">
            <span>{user.PostCount} bài viết</span>
            <span>{user.FriendCount} bạn bè</span>
            <span>Tham gia: {formatDate(user.CreatedAt)}</span>
          </div>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="action-buttons">
        {user.IsActive ? (
          <button onClick={handleBan} className="btn-danger">🔒 Khóa tài khoản</button>
        ) : (
          <button onClick={handleUnban} className="btn-success">🔓 Mở khóa</button>
        )}
        <button onClick={handleForceLogout} className="btn-warning">🚪 Buộc đăng xuất</button>
        <button onClick={handleResetPassword} className="btn-secondary">🔑 Reset mật khẩu</button>
        <button onClick={handleVerify} className="btn-primary">
          {user.IsVerified ? '❌ Gỡ tích xanh' : '✅ Cấp tích xanh'}
        </button>
      </div>

      {/* Tabs */}
      <div className="tabs">
        <button className={activeTab === 'info' ? 'active' : ''} onClick={() => setActiveTab('info')}>
          Thông tin
        </button>
        <button className={activeTab === 'login' ? 'active' : ''} onClick={() => setActiveTab('login')}>
          Lịch sử đăng nhập
        </button>
        <button className={activeTab === 'violations' ? 'active' : ''} onClick={() => setActiveTab('violations')}>
          Vi phạm ({violations.length})
        </button>
        <button className={activeTab === 'reports' ? 'active' : ''} onClick={() => setActiveTab('reports')}>
          Bị báo cáo ({reports.length})
        </button>
      </div>

      {/* Tab Content */}
      <div className="tab-content">
        {activeTab === 'info' && (
          <div className="info-grid">
            <div className="info-item">
              <label>Bio</label>
              <p>{user.Bio || 'Chưa có'}</p>
            </div>
            <div className="info-item">
              <label>Địa điểm</label>
              <p>{user.Location || 'Chưa có'}</p>
            </div>
            <div className="info-item">
              <label>Nơi làm việc</label>
              <p>{user.Workplace || 'Chưa có'}</p>
            </div>
            <div className="info-item">
              <label>Học vấn</label>
              <p>{user.Education || 'Chưa có'}</p>
            </div>
            <div className="info-item">
              <label>Ngày sinh</label>
              <p>{user.DateOfBirth ? formatDate(user.DateOfBirth) : 'Chưa có'}</p>
            </div>
            <div className="info-item">
              <label>Giới tính</label>
              <p>{user.Gender || 'Chưa có'}</p>
            </div>
            <div className="info-item">
              <label>Trạng thái</label>
              <p>{user.IsOnline ? '🟢 Online' : `⚪ Offline - Lần cuối: ${user.LastSeen ? formatTime(user.LastSeen) : 'N/A'}`}</p>
            </div>
          </div>
        )}

        {activeTab === 'login' && (
          <table className="data-table">
            <thead>
              <tr>
                <th>Thời gian</th>
                <th>IP</th>
                <th>Thiết bị</th>
                <th>Vị trí</th>
                <th>Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {loginHistory.length > 0 ? loginHistory.map((log, i) => (
                <tr key={i}>
                  <td>{formatTime(log.CreatedAt)}</td>
                  <td><code>{log.IpAddress}</code></td>
                  <td>{log.DeviceInfo || 'N/A'}</td>
                  <td>{log.Location || 'N/A'}</td>
                  <td>
                    <span className={`badge ${log.LoginStatus === 'success' ? 'success' : 'danger'}`}>
                      {log.LoginStatus}
                    </span>
                  </td>
                </tr>
              )) : (
                <tr><td colSpan="5" className="empty">Chưa có lịch sử</td></tr>
              )}
            </tbody>
          </table>
        )}

        {activeTab === 'violations' && (
          <table className="data-table">
            <thead>
              <tr>
                <th>Thời gian</th>
                <th>Loại</th>
                <th>Mô tả</th>
                <th>Hình phạt</th>
                <th>Xử lý bởi</th>
              </tr>
            </thead>
            <tbody>
              {violations.length > 0 ? violations.map(v => (
                <tr key={v.ViolationId}>
                  <td>{formatTime(v.CreatedAt)}</td>
                  <td><span className="badge danger">{v.ViolationType}</span></td>
                  <td>{v.Description}</td>
                  <td>{v.Penalty}</td>
                  <td>{v.IssuedByName || 'System'}</td>
                </tr>
              )) : (
                <tr><td colSpan="5" className="empty">Chưa có vi phạm</td></tr>
              )}
            </tbody>
          </table>
        )}

        {activeTab === 'reports' && (
          <table className="data-table">
            <thead>
              <tr>
                <th>Thời gian</th>
                <th>Người báo cáo</th>
                <th>Loại</th>
                <th>Lý do</th>
                <th>Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {reports.length > 0 ? reports.map(r => (
                <tr key={r.ReportId}>
                  <td>{formatTime(r.CreatedAt)}</td>
                  <td>{r.ReporterName}</td>
                  <td>{r.ReportType}</td>
                  <td>{r.Reason}</td>
                  <td>
                    <span className={`badge ${r.Status === 'pending' ? 'warning' : r.Status === 'resolved' ? 'success' : 'secondary'}`}>
                      {r.Status}
                    </span>
                  </td>
                </tr>
              )) : (
                <tr><td colSpan="5" className="empty">Chưa bị báo cáo</td></tr>
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};

export default UserDetail;
