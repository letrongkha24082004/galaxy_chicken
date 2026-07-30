import React, { useState, useEffect } from 'react';
import api from '../services/api';
import { formatDate, getMediaUrl } from '../utils/url';
import useAccessibleDialog from '../hooks/useAccessibleDialog';

const Ads = () => {
  const [ads, setAds] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingAd, setEditingAd] = useState(null);
  const [filter, setFilter] = useState('');
  const [formData, setFormData] = useState({
    title: '', content: '', imageUrl: '', linkUrl: '',
    position: 'feed', startDate: '', endDate: '', priority: 1
  });
  const dialogRef = useAccessibleDialog(showModal, () => setShowModal(false));

  useEffect(() => { loadData(); }, [filter]);

  const loadData = async () => {
    try {
      const [adsRes, statsRes] = await Promise.all([
        api.get(`/admin/ads${filter ? `?status=${filter}` : ''}`),
        api.get('/admin/ads/stats')
      ]);
      if (adsRes.data.success) setAds(adsRes.data.ads || []);
      if (statsRes.data.success) setStats(statsRes.data.stats);
    } catch (error) {
      console.error('Load error:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      if (editingAd) {
        await api.put(`/admin/ads/${editingAd.AdId}`, formData);
      } else {
        await api.post('/admin/ads', formData);
      }
      setShowModal(false);
      resetForm();
      loadData();
    } catch (error) {
      alert('Lỗi: ' + (error.response?.data?.message || 'Không thể lưu'));
    }
  };

  const handleEdit = (ad) => {
    setEditingAd(ad);
    setFormData({
      title: ad.Title || '',
      content: ad.Content || '',
      imageUrl: ad.ImageUrl || '',
      linkUrl: ad.LinkUrl || '',
      position: ad.Position || 'feed',
      startDate: ad.StartDate ? ad.StartDate.split('T')[0] : '',
      endDate: ad.EndDate ? ad.EndDate.split('T')[0] : '',
      priority: ad.Priority || 1,
      status: ad.Status || 'active'
    });
    setShowModal(true);
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Xóa quảng cáo này?')) return;
    try {
      await api.delete(`/admin/ads/${id}`);
      loadData();
    } catch (error) {
      alert('Lỗi xóa');
    }
  };

  const handleToggle = async (id) => {
    try {
      await api.post(`/admin/ads/${id}/toggle`);
      loadData();
    } catch (error) {
      alert('Lỗi');
    }
  };

  const resetForm = () => {
    setEditingAd(null);
    setFormData({ title: '', content: '', imageUrl: '', linkUrl: '', position: 'feed', startDate: '', endDate: '', priority: 1 });
  };

  const openCreateModal = () => {
    resetForm();
    setShowModal(true);
  };

  if (loading) return <div className="loading">Đang tải...</div>;

  return (
    <div className="page-container">
      <div className="page-header">
        <h1>📢 Quản lý Quảng cáo</h1>
        <button className="btn btn-primary" onClick={openCreateModal}>+ Tạo quảng cáo</button>
      </div>

      <div className="stats-grid" style={{ marginBottom: '24px' }}>
        <div className="stat-card">
          <div className="stat-icon">📊</div>
          <div className="stat-info">
            <span className="stat-value">{stats?.TotalAds || 0}</span>
            <span className="stat-label">Tổng quảng cáo</span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">✅</div>
          <div className="stat-info">
            <span className="stat-value">{stats?.ActiveAds || 0}</span>
            <span className="stat-label">Đang chạy</span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">👁️</div>
          <div className="stat-info">
            <span className="stat-value">{stats?.TotalViews?.toLocaleString() || 0}</span>
            <span className="stat-label">Lượt xem</span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon">👆</div>
          <div className="stat-info">
            <span className="stat-value">{stats?.TotalClicks?.toLocaleString() || 0}</span>
            <span className="stat-label">Lượt click</span>
          </div>
        </div>
      </div>

      <div style={{ marginBottom: '16px' }}>
        <select value={filter} onChange={(e) => setFilter(e.target.value)} className="form-select" style={{ width: '200px' }}>
          <option value="">Tất cả trạng thái</option>
          <option value="active">Đang chạy</option>
          <option value="paused">Tạm dừng</option>
        </select>
      </div>

      <div className="table-container">
        <table className="data-table">
          <thead>
            <tr>
              <th>Hình ảnh</th>
              <th>Tiêu đề</th>
              <th>Vị trí</th>
              <th>Thời gian</th>
              <th>Thống kê</th>
              <th>Trạng thái</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {ads.length === 0 ? (
              <tr><td colSpan="7" style={{ textAlign: 'center', padding: '40px' }}>Chưa có quảng cáo nào</td></tr>
            ) : (
              ads.map(ad => (
                <tr key={ad.AdId}>
                  <td>
                    {ad.ImageUrl ? (
                      <img src={getMediaUrl(ad.ImageUrl)} alt="" style={{ width: '80px', height: '50px', objectFit: 'cover', borderRadius: '4px' }} />
                    ) : (
                      <div style={{ width: '80px', height: '50px', background: '#f0f0f0', borderRadius: '4px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>📷</div>
                    )}
                  </td>
                  <td>
                    <strong>{ad.Title}</strong>
                    <br />
                    <small style={{ color: '#666' }}>{ad.Content?.substring(0, 50)}...</small>
                  </td>
                  <td>
                    <span className="badge badge-info">
                      {ad.Position === 'feed' ? 'Newsfeed' : ad.Position === 'sidebar' ? 'Sidebar' : ad.Position === 'banner' ? 'Banner' : ad.Position}
                    </span>
                  </td>
                  <td>
                    <small>
                      {ad.StartDate ? formatDate(ad.StartDate) : 'N/A'}
                      {ad.EndDate && ` - ${formatDate(ad.EndDate)}`}
                    </small>
                  </td>
                  <td>
                    <small>👁️ {ad.Views || 0} | 👆 {ad.Clicks || 0}</small>
                  </td>
                  <td>
                    <span className={`badge ${ad.Status === 'active' ? 'badge-success' : 'badge-warning'}`}>
                      {ad.Status === 'active' ? 'Đang chạy' : 'Tạm dừng'}
                    </span>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button className="btn btn-sm btn-secondary" onClick={() => handleEdit(ad)}>✏️</button>
                      <button className="btn btn-sm btn-warning" onClick={() => handleToggle(ad.AdId)}>
                        {ad.Status === 'active' ? '⏸️' : '▶️'}
                      </button>
                      <button className="btn btn-sm btn-danger" onClick={() => handleDelete(ad.AdId)}>🗑️</button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Modal */}
      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div ref={dialogRef} className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: '600px' }} role="dialog" aria-modal="true" aria-label={editingAd ? 'Sửa quảng cáo' : 'Tạo quảng cáo mới'} tabIndex={-1}>
            <h2>{editingAd ? 'Sửa quảng cáo' : 'Tạo quảng cáo mới'}</h2>
            <form onSubmit={handleSubmit}>
              <div className="form-group">
                <label>Tiêu đề *</label>
                <input
                  type="text"
                  value={formData.title}
                  onChange={e => setFormData({...formData, title: e.target.value})}
                  placeholder="VD: Khuyến mãi mùa hè"
                  required
                />
              </div>
              
              <div className="form-group">
                <label>Nội dung *</label>
                <textarea
                  value={formData.content}
                  onChange={e => setFormData({...formData, content: e.target.value})}
                  placeholder="Mô tả chi tiết về quảng cáo..."
                  rows={3}
                  required
                />
              </div>
              
              <div className="form-group">
                <label>Link hình ảnh</label>
                <input
                  type="url"
                  value={formData.imageUrl}
                  onChange={e => setFormData({...formData, imageUrl: e.target.value})}
                  placeholder="https://example.com/image.jpg"
                />
                {formData.imageUrl && (
                  <img src={getMediaUrl(formData.imageUrl)} alt="Preview" style={{ maxWidth: '200px', marginTop: '8px', borderRadius: '8px' }} />
                )}
              </div>
              
              <div className="form-group">
                <label>Link đích (khi click vào quảng cáo)</label>
                <input
                  type="url"
                  value={formData.linkUrl}
                  onChange={e => setFormData({...formData, linkUrl: e.target.value})}
                  placeholder="https://example.com/landing-page"
                />
              </div>
              
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                <div className="form-group">
                  <label>Vị trí hiển thị</label>
                  <select value={formData.position} onChange={e => setFormData({...formData, position: e.target.value})}>
                    <option value="feed">Newsfeed (giữa các bài viết)</option>
                    <option value="sidebar">Sidebar (cột bên phải)</option>
                    <option value="banner">Banner (đầu trang)</option>
                  </select>
                </div>
                
                <div className="form-group">
                  <label>Độ ưu tiên</label>
                  <select value={formData.priority} onChange={e => setFormData({...formData, priority: parseInt(e.target.value)})}>
                    <option value={1}>Thấp</option>
                    <option value={2}>Trung bình</option>
                    <option value={3}>Cao</option>
                  </select>
                </div>
              </div>
              
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                <div className="form-group">
                  <label>Ngày bắt đầu</label>
                  <input
                    type="date"
                    value={formData.startDate}
                    onChange={e => setFormData({...formData, startDate: e.target.value})}
                  />
                </div>
                
                <div className="form-group">
                  <label>Ngày kết thúc</label>
                  <input
                    type="date"
                    value={formData.endDate}
                    onChange={e => setFormData({...formData, endDate: e.target.value})}
                  />
                </div>
              </div>
              
              {editingAd && (
                <div className="form-group">
                  <label>Trạng thái</label>
                  <select value={formData.status} onChange={e => setFormData({...formData, status: e.target.value})}>
                    <option value="active">Đang chạy</option>
                    <option value="paused">Tạm dừng</option>
                  </select>
                </div>
              )}
              
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '24px' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)}>Hủy</button>
                <button type="submit" className="btn btn-primary">{editingAd ? 'Cập nhật' : 'Tạo quảng cáo'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default Ads;
