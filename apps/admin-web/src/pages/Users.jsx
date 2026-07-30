import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import { getAvatarUrl, formatDate } from '../utils/url';

const Users = () => {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0 });

  useEffect(() => {
    fetchUsers();
  }, [pagination.page, status]);

  const fetchUsers = async () => {
    try {
      const res = await api.get('/admin/users', {
        params: { page: pagination.page, limit: pagination.limit, search, status }
      });
      setUsers(res.data.users);
      setPagination(prev => ({ ...prev, total: res.data.pagination.total }));
    } catch (error) {
      console.error('Fetch users error:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = (e) => {
    e.preventDefault();
    setPagination(prev => ({ ...prev, page: 1 }));
    fetchUsers();
  };

  const handleBan = async (userId) => {
    const reason = prompt('Lý do khóa tài khoản:');
    if (!reason) return;
    
    try {
      await api.post(`/admin/users/${userId}/ban`, { reason });
      fetchUsers();
      alert('Đã khóa tài khoản');
    } catch (error) {
      alert('Lỗi: ' + error.response?.data?.message);
    }
  };

  const handleUnban = async (userId) => {
    if (!confirm('Mở khóa tài khoản này?')) return;
    try {
      await api.post(`/admin/users/${userId}/unban`);
      fetchUsers();
      alert('Đã mở khóa');
    } catch (error) {
      alert('Lỗi: ' + error.response?.data?.message);
    }
  };

  const handleVerify = async (userId, currentStatus) => {
    try {
      await api.post(`/admin/users/${userId}/verify`, { verified: !currentStatus });
      fetchUsers();
      alert(currentStatus ? 'Đã gỡ tích xanh' : 'Đã cấp tích xanh');
    } catch (error) {
      alert('Lỗi: ' + error.response?.data?.message);
    }
  };

  if (loading) return <div className="loading">Đang tải...</div>;

  return (
    <div className="users-page">
      <div className="page-header">
        <h1>👥 Quản lý người dùng</h1>
        <div className="header-stats">
          <span>Tổng: {pagination.total}</span>
        </div>
      </div>

      {/* Filters */}
      <div className="filters">
        <form onSubmit={handleSearch} className="search-form">
          <input
            type="text"
            placeholder="Tìm theo tên, email, username..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button type="submit">🔍 Tìm</button>
        </form>

        <select value={status} onChange={(e) => { setStatus(e.target.value); setPagination(p => ({...p, page: 1})); }}>
          <option value="">Tất cả trạng thái</option>
          <option value="active">Đang hoạt động</option>
          <option value="banned">Đã khóa</option>
          <option value="verified">Đã xác minh</option>
        </select>
      </div>

      {/* Users Table */}
      <div className="table-container">
        <table>
          <thead>
            <tr>
              <th>User</th>
              <th>Email</th>
              <th>Trạng thái</th>
              <th>Bài viết</th>
              <th>Vi phạm</th>
              <th>Ngày tạo</th>
              <th>Hành động</th>
            </tr>
          </thead>
          <tbody>
            {users.map(user => (
              <tr key={user.UserId} className={!user.IsActive ? 'banned' : ''}>
                <td>
                  <Link to={`/users/${user.UserId}`} className="user-cell">
                    <img 
                      src={getAvatarUrl(user.Avatar, user.UserId)} 
                      alt="" 
                    />
                    <div>
                      <strong>{user.FullName} {user.IsVerified ? '✅' : ''}</strong>
                      <span>@{user.Username}</span>
                    </div>
                  </Link>
                </td>
                <td>{user.Email}</td>
                <td>
                  {user.IsActive ? (
                    <span className={`badge ${user.IsOnline ? 'online' : 'offline'}`}>
                      {user.IsOnline ? '🟢 Online' : '⚪ Offline'}
                    </span>
                  ) : (
                    <span className="badge banned">🔴 Đã khóa</span>
                  )}
                </td>
                <td>{user.PostCount}</td>
                <td>
                  {user.ViolationCount > 0 ? (
                    <span className="badge warning">{user.ViolationCount} vi phạm</span>
                  ) : '-'}
                </td>
                <td>{formatDate(user.CreatedAt)}</td>
                <td>
                  <div className="actions">
                    <Link to={`/users/${user.UserId}`} className="btn-view">👁️</Link>
                    {user.IsActive ? (
                      <button onClick={() => handleBan(user.UserId)} className="btn-ban">🔒</button>
                    ) : (
                      <button onClick={() => handleUnban(user.UserId)} className="btn-unban">🔓</button>
                    )}
                    <button onClick={() => handleVerify(user.UserId, user.IsVerified)} className="btn-verify">
                      {user.IsVerified ? '❌' : '✅'}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="pagination">
        <button 
          disabled={pagination.page === 1}
          onClick={() => setPagination(p => ({...p, page: p.page - 1}))}
        >
          ← Trước
        </button>
        <span>Trang {pagination.page} / {Math.ceil(pagination.total / pagination.limit)}</span>
        <button 
          disabled={pagination.page >= Math.ceil(pagination.total / pagination.limit)}
          onClick={() => setPagination(p => ({...p, page: p.page + 1}))}
        >
          Sau →
        </button>
      </div>
    </div>
  );
};

export default Users;
