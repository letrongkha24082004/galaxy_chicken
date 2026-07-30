import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import { getAvatarUrl, formatTime } from '../utils/url';

const Reports = () => {
  const [reports, setReports] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('pending');
  const [selectedReports, setSelectedReports] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0 });

  useEffect(() => {
    fetchReports();
  }, [pagination.page, status]);

  const fetchReports = async () => {
    try {
      const res = await api.get('/admin/reports', {
        params: { page: pagination.page, limit: pagination.limit, status }
      });
      setReports(res.data.reports);
      setStats(res.data.stats);
      setPagination(prev => ({ ...prev, total: res.data.pagination.total }));
    } catch (error) {
      console.error('Fetch reports error:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleResolve = async (reportId, action) => {
    const resolution = action === 'delete' ? prompt('Ghi chú xử lý:') : null;
    try {
      await api.post(`/admin/reports/${reportId}/resolve`, { action, resolution });
      fetchReports();
      alert('Đã xử lý báo cáo');
    } catch (error) {
      alert('Lỗi: ' + error.response?.data?.message);
    }
  };

  const handleMassAction = async (action) => {
    if (selectedReports.length === 0) {
      alert('Chọn ít nhất 1 báo cáo');
      return;
    }
    if (!confirm(`${action === 'reject' ? 'Từ chối' : 'Xử lý'} ${selectedReports.length} báo cáo?`)) return;
    
    try {
      await api.post('/admin/reports/mass-action', { reportIds: selectedReports, action });
      setSelectedReports([]);
      fetchReports();
      alert('Đã xử lý');
    } catch (error) {
      alert('Lỗi: ' + error.response?.data?.message);
    }
  };

  const toggleSelect = (id) => {
    setSelectedReports(prev => 
      prev.includes(id) ? prev.filter(r => r !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (selectedReports.length === reports.length) {
      setSelectedReports([]);
    } else {
      setSelectedReports(reports.map(r => r.ReportId));
    }
  };

  if (loading) return <div className="loading">Đang tải...</div>;

  return (
    <div className="reports-page">
      <div className="page-header">
        <h1>🚨 Kiểm duyệt nội dung</h1>
      </div>

      {/* Stats */}
      {stats && (
        <div className="report-stats">
          <div className="stat-item pending" onClick={() => setStatus('pending')}>
            <span className="count">{stats.pending}</span>
            <span className="label">Chờ xử lý</span>
          </div>
          <div className="stat-item resolved" onClick={() => setStatus('resolved')}>
            <span className="count">{stats.resolved}</span>
            <span className="label">Đã xử lý</span>
          </div>
          <div className="stat-item rejected" onClick={() => setStatus('rejected')}>
            <span className="count">{stats.rejected}</span>
            <span className="label">Từ chối</span>
          </div>
          <div className="stat-item total">
            <span className="count">{stats.total}</span>
            <span className="label">Tổng cộng</span>
          </div>
        </div>
      )}

      {/* Filters & Mass Actions */}
      <div className="filters">
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPagination(p => ({...p, page: 1})); }}>
          <option value="pending">⏳ Chờ xử lý</option>
          <option value="resolved">✅ Đã xử lý</option>
          <option value="rejected">❌ Từ chối</option>
        </select>

        {status === 'pending' && selectedReports.length > 0 && (
          <div className="mass-actions">
            <span>{selectedReports.length} đã chọn</span>
            <button onClick={() => handleMassAction('resolve')} className="btn-success">✅ Xử lý tất cả</button>
            <button onClick={() => handleMassAction('reject')} className="btn-secondary">❌ Từ chối tất cả</button>
          </div>
        )}
      </div>

      {/* Reports Table */}
      <div className="table-container">
        <table>
          <thead>
            <tr>
              {status === 'pending' && (
                <th>
                  <input type="checkbox" checked={selectedReports.length === reports.length && reports.length > 0} onChange={toggleSelectAll} />
                </th>
              )}
              <th>Người báo cáo</th>
              <th>Đối tượng</th>
              <th>Loại</th>
              <th>Lý do</th>
              <th>Thời gian</th>
              <th>Hành động</th>
            </tr>
          </thead>
          <tbody>
            {reports.length > 0 ? reports.map(report => (
              <tr key={report.ReportId}>
                {status === 'pending' && (
                  <td>
                    <input 
                      type="checkbox" 
                      checked={selectedReports.includes(report.ReportId)}
                      onChange={() => toggleSelect(report.ReportId)}
                    />
                  </td>
                )}
                <td>
                  <div className="user-cell">
                    <img src={getAvatarUrl(report.ReporterAvatar, report.ReporterId)} alt="" />
                    <span>{report.ReporterName}</span>
                  </div>
                </td>
                <td>
                  {report.ReportedUserName && (
                    <Link to={`/users/${report.ReportedUserId}`} className="user-cell">
                      <img src={getAvatarUrl(report.ReportedUserAvatar, report.ReportedUserId)} alt="" />
                      <span>{report.ReportedUserName}</span>
                    </Link>
                  )}
                  {report.PostId && <span className="badge">Bài viết #{report.PostId}</span>}
                  {report.CommentId && <span className="badge">Comment #{report.CommentId}</span>}
                </td>
                <td><span className="badge warning">{report.ReportType}</span></td>
                <td className="reason-cell">{report.Reason}</td>
                <td>{formatTime(report.CreatedAt)}</td>
                <td>
                  {status === 'pending' ? (
                    <div className="actions">
                      <Link to={`/reports/${report.ReportId}`} className="btn-view">👁️ Xem</Link>
                      <button onClick={() => handleResolve(report.ReportId, 'delete')} className="btn-danger">🗑️ Xóa</button>
                      <button onClick={() => handleResolve(report.ReportId, 'keep')} className="btn-success">✅ Giữ</button>
                      <button onClick={() => handleResolve(report.ReportId, 'reject')} className="btn-secondary">❌</button>
                    </div>
                  ) : (
                    <span className={`badge ${report.Status === 'resolved' ? 'success' : 'secondary'}`}>
                      {report.Status === 'resolved' ? '✅ Đã xử lý' : '❌ Từ chối'}
                    </span>
                  )}
                </td>
              </tr>
            )) : (
              <tr><td colSpan={status === 'pending' ? 7 : 6} className="empty">Không có báo cáo</td></tr>
            )}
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
        <span>Trang {pagination.page} / {Math.ceil(pagination.total / pagination.limit) || 1}</span>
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

export default Reports;
