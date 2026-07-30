import { useState, useEffect } from 'react'
import { adsAPI, walletAPI, uploadAPI } from '../services/api'
import { formatDate, getMediaUrl } from '../utils/url'
import useAccessibleDialog from '../hooks/useAccessibleDialog'
import './AdsManager.css'

function AdsManager() {
  const [campaigns, setCampaigns] = useState([])
  const [stats, setStats] = useState(null)
  const [wallet, setWallet] = useState(null)
  const [loading, setLoading] = useState(true)
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [showDetailModal, setShowDetailModal] = useState(false)
  const [selectedCampaign, setSelectedCampaign] = useState(null)
  const [filter, setFilter] = useState('')
  const [formData, setFormData] = useState({
    name: '',
    type: 'display_ad',
    budget: '',
    dailyBudget: '',
    bidAmount: '1',
    bidType: 'cpc',
    startDate: '',
    endDate: '',
    targetAudience: { ageMin: 18, ageMax: 65, gender: 'all', locations: [] }
  })
  const [creativeForm, setCreativeForm] = useState({
    type: 'image',
    title: '',
    description: '',
    mediaUrl: '',
    destinationUrl: '',
    callToAction: 'learn_more'
  })
  const createDialogRef = useAccessibleDialog(showCreateModal, () => setShowCreateModal(false))
  const detailDialogRef = useAccessibleDialog(showDetailModal, () => setShowDetailModal(false))

  useEffect(() => {
    loadData()
  }, [filter])

  const loadData = async () => {
    try {
      const [campaignsRes, statsRes, walletRes] = await Promise.all([
        adsAPI.getCampaigns(filter),
        adsAPI.getStats(),
        walletAPI.get()
      ])
      if (campaignsRes.success) setCampaigns(campaignsRes.campaigns || [])
      if (statsRes.success) setStats(statsRes.stats)
      if (walletRes.success) setWallet(walletRes.wallet)
    } catch (error) {
      console.error('Load data error:', error)
    } finally {
      setLoading(false)
    }
  }

  const handleCreateCampaign = async (e) => {
    e.preventDefault()
    if (!formData.name || !formData.budget) {
      alert('Vui lòng nhập tên và ngân sách')
      return
    }
    try {
      const res = await adsAPI.createCampaign({
        ...formData,
        budget: parseFloat(formData.budget),
        dailyBudget: formData.dailyBudget ? parseFloat(formData.dailyBudget) : null,
        bidAmount: parseFloat(formData.bidAmount)
      })
      if (res.success) {
        alert('Đã tạo chiến dịch, chờ admin duyệt!')
        setShowCreateModal(false)
        setFormData({ name: '', type: 'display_ad', budget: '', dailyBudget: '', bidAmount: '1', bidType: 'cpc', startDate: '', endDate: '', targetAudience: { ageMin: 18, ageMax: 65, gender: 'all', locations: [] } })
        loadData()
      } else {
        alert(res.message || 'Lỗi tạo chiến dịch')
      }
    } catch (error) {
      alert('Lỗi kết nối server')
    }
  }

  const handleViewDetail = async (campaign) => {
    try {
      const res = await adsAPI.getCampaign(campaign.CampaignId)
      if (res.success) {
        setSelectedCampaign(res)
        setShowDetailModal(true)
      }
    } catch (error) {
      console.error('Get detail error:', error)
    }
  }

  const handleToggle = async (campaignId) => {
    try {
      const res = await adsAPI.toggleCampaign(campaignId)
      if (res.success) {
        loadData()
      } else {
        alert(res.message)
      }
    } catch (error) {
      alert('Lỗi')
    }
  }

  const handleDelete = async (campaignId) => {
    if (!confirm('Xóa chiến dịch này? Số dư còn lại sẽ được hoàn về ví.')) return
    try {
      const res = await adsAPI.deleteCampaign(campaignId)
      if (res.success) {
        alert(res.message)
        loadData()
      } else {
        alert(res.message)
      }
    } catch (error) {
      alert('Lỗi')
    }
  }

  const handleAddCreative = async (e) => {
    e.preventDefault()
    if (!selectedCampaign || !creativeForm.title || !creativeForm.destinationUrl) return
    try {
      const res = await adsAPI.addCreative(selectedCampaign.campaign.CampaignId, creativeForm)
      if (res.success) {
        handleViewDetail(selectedCampaign.campaign)
        setCreativeForm({ type: 'image', title: '', description: '', mediaUrl: '', destinationUrl: '', callToAction: 'learn_more' })
      } else {
        alert(res.message)
      }
    } catch (error) {
      alert(error.message || 'Không thể thêm mẫu quảng cáo')
    }
  }

  const handleUploadMedia = async (e) => {
    const file = e.target.files[0]
    if (!file) return
    try {
      const res = await uploadAPI.uploadFile(file)
      const fileUrl = res.file?.FileUrl
      if (res.success && fileUrl) {
        setCreativeForm((previous) => ({ ...previous, mediaUrl: fileUrl }))
      } else {
        throw new Error('Máy chủ không trả về đường dẫn tệp đã tải lên')
      }
    } catch (error) {
      alert(error.message || 'Không thể tải tệp lên')
    }
  }

  const getStatusBadge = (status) => {
    const badges = {
      draft: { text: 'Nháp', class: 'badge-secondary' },
      pending_review: { text: 'Chờ duyệt', class: 'badge-warning' },
      active: { text: 'Đang chạy', class: 'badge-success' },
      paused: { text: 'Tạm dừng', class: 'badge-info' },
      rejected: { text: 'Bị từ chối', class: 'badge-danger' },
      completed: { text: 'Hoàn thành', class: 'badge-secondary' }
    }
    const badge = badges[status] || { text: status, class: 'badge-secondary' }
    return <span className={`badge ${badge.class}`}>{badge.text}</span>
  }

  if (loading) return <div className="ads-loading">Đang tải...</div>

  return (
    <div className="ads-manager">
      <div className="ads-header">
        <h1>📢 Quản lý Quảng cáo</h1>
        <button className="btn-create" onClick={() => setShowCreateModal(true)}>+ Tạo chiến dịch</button>
      </div>

      <div className="ads-stats">
        <div className="stat-card">
          <span className="stat-icon">💰</span>
          <div className="stat-info">
            <span className="stat-value">{wallet?.Balance?.toLocaleString() || 0}</span>
            <span className="stat-label">Số dư ví (coin)</span>
          </div>
        </div>
        <div className="stat-card">
          <span className="stat-icon">📊</span>
          <div className="stat-info">
            <span className="stat-value">{stats?.TotalCampaigns || 0}</span>
            <span className="stat-label">Tổng chiến dịch</span>
          </div>
        </div>
        <div className="stat-card">
          <span className="stat-icon">🚀</span>
          <div className="stat-info">
            <span className="stat-value">{stats?.ActiveCampaigns || 0}</span>
            <span className="stat-label">Đang chạy</span>
          </div>
        </div>
        <div className="stat-card">
          <span className="stat-icon">👁️</span>
          <div className="stat-info">
            <span className="stat-value">{stats?.TotalImpressions?.toLocaleString() || 0}</span>
            <span className="stat-label">Lượt hiển thị</span>
          </div>
        </div>
        <div className="stat-card">
          <span className="stat-icon">👆</span>
          <div className="stat-info">
            <span className="stat-value">{stats?.TotalClicks?.toLocaleString() || 0}</span>
            <span className="stat-label">Lượt click</span>
          </div>
        </div>
      </div>

      <div className="ads-filter">
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">Tất cả trạng thái</option>
          <option value="pending_review">Chờ duyệt</option>
          <option value="active">Đang chạy</option>
          <option value="paused">Tạm dừng</option>
          <option value="rejected">Bị từ chối</option>
          <option value="completed">Hoàn thành</option>
        </select>
      </div>

      <div className="campaigns-list">
        {campaigns.length === 0 ? (
          <div className="empty-state">
            <span>📭</span>
            <p>Chưa có chiến dịch nào</p>
            <button onClick={() => setShowCreateModal(true)}>Tạo chiến dịch đầu tiên</button>
          </div>
        ) : (
          campaigns.map(c => (
            <div key={c.CampaignId} className="campaign-card">
              <div className="campaign-header">
                <h3>{c.Name}</h3>
                {getStatusBadge(c.Status)}
              </div>
              <div className="campaign-info">
                <div><strong>Loại:</strong> {c.Type === 'display_ad' ? 'Hiển thị' : c.Type === 'video_ad' ? 'Video' : 'Bài viết'}</div>
                <div><strong>Ngân sách:</strong> {c.Budget?.toLocaleString()} coin</div>
                <div><strong>Đã chi:</strong> {c.SpentAmount?.toLocaleString() || 0} coin</div>
                <div><strong>Hiển thị:</strong> {c.TotalImpressions?.toLocaleString() || 0}</div>
                <div><strong>Click:</strong> {c.TotalClicks?.toLocaleString() || 0}</div>
              </div>
              <div className="campaign-actions">
                <button className="btn-view" onClick={() => handleViewDetail(c)}>Chi tiết</button>
                {(c.Status === 'active' || c.Status === 'paused') && (
                  <button className="btn-toggle" onClick={() => handleToggle(c.CampaignId)}>
                    {c.Status === 'active' ? 'Tạm dừng' : 'Tiếp tục'}
                  </button>
                )}
                <button className="btn-delete" onClick={() => handleDelete(c.CampaignId)}>Xóa</button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Create Campaign Modal */}
      {showCreateModal && (
        <div className="modal-overlay" onClick={() => setShowCreateModal(false)}>
          <div ref={createDialogRef} className="modal-content" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Tạo chiến dịch quảng cáo" tabIndex={-1}>
            <h2>Tạo chiến dịch mới</h2>
            <form onSubmit={handleCreateCampaign}>
              <div className="form-group">
                <label>Tên chiến dịch *</label>
                <input type="text" value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} placeholder="VD: Quảng cáo sản phẩm mới" required />
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label>Loại quảng cáo</label>
                  <select value={formData.type} onChange={e => setFormData({...formData, type: e.target.value})}>
                    <option value="display_ad">Hiển thị (Banner)</option>
                    <option value="video_ad">Video</option>
                    <option value="sponsored_post">Bài viết tài trợ</option>
                  </select>
                </div>
                <div className="form-group">
                  <label>Hình thức đấu thầu</label>
                  <select value={formData.bidType} onChange={e => setFormData({...formData, bidType: e.target.value})}>
                    <option value="cpc">CPC (Trả theo click)</option>
                    <option value="cpm">CPM (Trả theo 1000 hiển thị)</option>
                  </select>
                </div>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label>Tổng ngân sách (coin) *</label>
                  <input type="number" value={formData.budget} onChange={e => setFormData({...formData, budget: e.target.value})} placeholder="VD: 100000" min="1000" required />
                </div>
                <div className="form-group">
                  <label>Ngân sách/ngày (coin)</label>
                  <input type="number" value={formData.dailyBudget} onChange={e => setFormData({...formData, dailyBudget: e.target.value})} placeholder="Không giới hạn" />
                </div>
              </div>
              <div className="form-group">
                <label>Giá thầu ({formData.bidType === 'cpc' ? 'coin/click' : 'coin/1000 hiển thị'})</label>
                <input type="number" value={formData.bidAmount} onChange={e => setFormData({...formData, bidAmount: e.target.value})} min="0.1" step="0.1" />
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label>Ngày bắt đầu</label>
                  <input type="date" value={formData.startDate} onChange={e => setFormData({...formData, startDate: e.target.value})} />
                </div>
                <div className="form-group">
                  <label>Ngày kết thúc</label>
                  <input type="date" value={formData.endDate} onChange={e => setFormData({...formData, endDate: e.target.value})} />
                </div>
              </div>
              <h4>Đối tượng mục tiêu</h4>
              <div className="form-row">
                <div className="form-group">
                  <label>Độ tuổi từ</label>
                  <input type="number" value={formData.targetAudience.ageMin} onChange={e => setFormData({...formData, targetAudience: {...formData.targetAudience, ageMin: parseInt(e.target.value)}})} min="13" max="65" />
                </div>
                <div className="form-group">
                  <label>đến</label>
                  <input type="number" value={formData.targetAudience.ageMax} onChange={e => setFormData({...formData, targetAudience: {...formData.targetAudience, ageMax: parseInt(e.target.value)}})} min="13" max="100" />
                </div>
                <div className="form-group">
                  <label>Giới tính</label>
                  <select value={formData.targetAudience.gender} onChange={e => setFormData({...formData, targetAudience: {...formData.targetAudience, gender: e.target.value}})}>
                    <option value="all">Tất cả</option>
                    <option value="male">Nam</option>
                    <option value="female">Nữ</option>
                  </select>
                </div>
              </div>
              <div className="modal-actions">
                <button type="button" className="btn-cancel" onClick={() => setShowCreateModal(false)}>Hủy</button>
                <button type="submit" className="btn-submit">Tạo chiến dịch</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Campaign Detail Modal */}
      {showDetailModal && selectedCampaign && (
        <div className="modal-overlay" onClick={() => setShowDetailModal(false)}>
          <div ref={detailDialogRef} className="modal-content modal-large" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Chi tiết chiến dịch quảng cáo" tabIndex={-1}>
            <h2>{selectedCampaign.campaign.Name}</h2>
            <div className="detail-status">{getStatusBadge(selectedCampaign.campaign.Status)}</div>
            
            <div className="detail-section">
              <h4>Thông tin chiến dịch</h4>
              <div className="detail-grid">
                <div><strong>Loại:</strong> {selectedCampaign.campaign.Type}</div>
                <div><strong>Ngân sách:</strong> {selectedCampaign.campaign.Budget?.toLocaleString()} coin</div>
                <div><strong>Đã chi:</strong> {selectedCampaign.campaign.SpentAmount?.toLocaleString() || 0} coin</div>
                <div><strong>Giá thầu:</strong> {selectedCampaign.campaign.BidAmount} ({selectedCampaign.campaign.BidType})</div>
                <div><strong>Bắt đầu:</strong> {selectedCampaign.campaign.StartDate ? formatDate(selectedCampaign.campaign.StartDate) : 'Ngay lập tức'}</div>
                <div><strong>Kết thúc:</strong> {selectedCampaign.campaign.EndDate ? formatDate(selectedCampaign.campaign.EndDate) : 'Không giới hạn'}</div>
              </div>
            </div>

            <div className="detail-section">
              <h4>Đối tượng mục tiêu</h4>
              <div className="detail-grid">
                <div><strong>Độ tuổi:</strong> {selectedCampaign.campaign.TargetAudience?.ageMin || 18} - {selectedCampaign.campaign.TargetAudience?.ageMax || 65}</div>
                <div><strong>Giới tính:</strong> {selectedCampaign.campaign.TargetAudience?.gender === 'all' ? 'Tất cả' : selectedCampaign.campaign.TargetAudience?.gender === 'male' ? 'Nam' : 'Nữ'}</div>
              </div>
            </div>

            <div className="detail-section">
              <h4>Nội dung quảng cáo ({selectedCampaign.creatives?.length || 0})</h4>
              {selectedCampaign.creatives?.length > 0 ? (
                <div className="creatives-list">
                  {selectedCampaign.creatives.map(cr => (
                    <div key={cr.CreativeId} className="creative-item">
                      {cr.MediaUrl && <img src={getMediaUrl(cr.MediaUrl)} alt={cr.Title} />}
                      <div className="creative-info">
                        <strong>{cr.Title}</strong>
                        <p>{cr.Description}</p>
                        <small>{cr.DestinationUrl}</small>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="no-creatives">Chưa có nội dung quảng cáo</p>
              )}
              
              {['draft', 'pending_review', 'rejected'].includes(selectedCampaign.campaign.Status) && (
                <form className="add-creative-form" onSubmit={handleAddCreative}>
                  <h5>Thêm nội dung mới</h5>
                  <div className="form-group">
                    <label>Tiêu đề *</label>
                    <input type="text" value={creativeForm.title} onChange={e => setCreativeForm({...creativeForm, title: e.target.value})} required />
                  </div>
                  <div className="form-group">
                    <label>Mô tả</label>
                    <textarea value={creativeForm.description} onChange={e => setCreativeForm({...creativeForm, description: e.target.value})} />
                  </div>
                  <div className="form-group">
                    <label>Hình ảnh/Video</label>
                    <input type="file" accept="image/*,video/*" onChange={handleUploadMedia} />
                    {creativeForm.mediaUrl && <img src={getMediaUrl(creativeForm.mediaUrl)} alt="Preview" className="media-preview" />}
                  </div>
                  <div className="form-group">
                    <label>Link đích</label>
                    <input type="url" value={creativeForm.destinationUrl} onChange={e => setCreativeForm({...creativeForm, destinationUrl: e.target.value})} placeholder="https://..." required />
                  </div>
                  <div className="form-group">
                    <label>Nút CTA</label>
                    <select value={creativeForm.callToAction} onChange={e => setCreativeForm({...creativeForm, callToAction: e.target.value})}>
                      <option value="learn_more">Tìm hiểu thêm</option>
                      <option value="shop_now">Mua ngay</option>
                      <option value="sign_up">Đăng ký</option>
                      <option value="contact_us">Liên hệ</option>
                      <option value="download">Tải xuống</option>
                    </select>
                  </div>
                  <button type="submit" className="btn-add-creative">Thêm nội dung</button>
                </form>
              )}
            </div>

            {selectedCampaign.stats?.length > 0 && (
              <div className="detail-section">
                <h4>Thống kê theo ngày</h4>
                <table className="stats-table">
                  <thead>
                    <tr><th>Ngày</th><th>Hiển thị</th><th>Click</th><th>CTR</th><th>Chi phí</th></tr>
                  </thead>
                  <tbody>
                    {selectedCampaign.stats.map((s, i) => (
                      <tr key={i}>
                        <td>{formatDate(s.Date)}</td>
                        <td>{s.Impressions?.toLocaleString()}</td>
                        <td>{s.Clicks?.toLocaleString()}</td>
                        <td>{s.Impressions > 0 ? ((s.Clicks / s.Impressions) * 100).toFixed(2) : 0}%</td>
                        <td>{s.Spend?.toLocaleString()} coin</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="modal-actions">
              <button className="btn-cancel" onClick={() => setShowDetailModal(false)}>Đóng</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default AdsManager
