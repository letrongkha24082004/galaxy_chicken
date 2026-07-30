import { useState, useEffect } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import api from '../services/api';
import { getAvatarUrl, formatDate } from '../utils/url';

const Finance = () => {
  const [activeTab, setActiveTab] = useState('revenue');
  const [revenue, setRevenue] = useState(null);
  const [payouts, setPayouts] = useState([]);
  const [payoutStats, setPayoutStats] = useState(null);
  const [fraudAlerts, setFraudAlerts] = useState([]);
  const [ads, setAds] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchData();
  }, [activeTab]);

  const fetchData = async () => {
    setLoading(true);
    try {
      if (activeTab === 'revenue') {
        const res = await api.get('/admin/finance/revenue');
        setRevenue(res.data);
      } else if (activeTab === 'payouts') {
        const res = await api.get('/admin/finance/payouts');
        setPayouts(res.data.payouts);
        setPayoutStats(res.data.stats);
      } else if (activeTab === 'fraud') {
        const res = await api.get('/admin/finance/fraud-alerts');
        setFraudAlerts(res.data.alerts);
      } else if (activeTab === 'ads') {
        const res = await api.get('/admin/finance/ads');
        setAds(res.data.campaigns);
      }
    } catch (error) {
      console.error('Fetch finance error:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleApprovePayout = async (id) => {
    if (!confirm('Duyệt yêu cầu rút tiền này?')) return;
    try {
      await api.post(`/admin/finance/payouts/${id}/approve`);
      fetchData();
      alert('Đã duyệt');
    } catch (error) {
      alert('Lỗi: ' + error.response?.data?.message);
    }
  };

  const handleRejectPayout = async (id) => {
    const reason = prompt('Lý do từ chối:');
    if (!reason) return;
    try {
      await api.post(`/admin/finance/payouts/${id}/reject`, { reason });
      fetchData();
      alert('Đã từ chối và hoàn tiền');
    } catch (error) {
      alert('Lỗi: ' + error.response?.data?.message);
    }
  };

  const handleCompletePayout = async (id) => {
    const transactionRef = prompt('Mã giao dịch ngân hàng:');
    if (!transactionRef) return;
    try {
      await api.post(`/admin/finance/payouts/${id}/complete`, { transactionRef });
      fetchData();
      alert('Đã hoàn thành');
    } catch (error) {
      alert('Lỗi: ' + error.response?.data?.message);
    }
  };

  const handleResolveFraud = async (id, action) => {
    const resolution = prompt('Ghi chú xử lý:');
    try {
      await api.post(`/admin/finance/fraud-alerts/${id}/resolve`, { action, resolution });
      fetchData();
      alert('Đã xử lý');
    } catch (error) {
      alert('Lỗi: ' + error.response?.data?.message);
    }
  };

  const handleReviewAd = async (id, action) => {
    const reason = action === 'reject' ? prompt('Lý do từ chối:') : null;
    try {
      await api.post(`/admin/finance/ads/${id}/review`, { action, reason });
      fetchData();
      alert(action === 'approve' ? 'Đã duyệt' : 'Đã từ chối');
    } catch (error) {
      alert('Lỗi: ' + error.response?.data?.message);
    }
  };

  const COLORS = ['#4ade80', '#60a5fa', '#f59e0b', '#ef4444'];

  return (
    <div className="finance-page">
      <h1>💰 Quản lý Tài chính</h1>

      <div className="tabs">
        <button className={activeTab === 'revenue' ? 'active' : ''} onClick={() => setActiveTab('revenue')}>
          📊 Doanh thu
        </button>
        <button className={activeTab === 'payouts' ? 'active' : ''} onClick={() => setActiveTab('payouts')}>
          💸 Rút tiền {payoutStats?.Pending > 0 && <span className="badge warning">{payoutStats.Pending}</span>}
        </button>
        <button className={activeTab === 'fraud' ? 'active' : ''} onClick={() => setActiveTab('fraud')}>
          🚨 Gian lận
        </button>
        <button className={activeTab === 'ads' ? 'active' : ''} onClick={() => setActiveTab('ads')}>
          📢 Quảng cáo
        </button>
      </div>

      {loading ? <div className="loading">Đang tải...</div> : (
        <div className="tab-content">
          {/* Revenue Dashboard */}
          {activeTab === 'revenue' && revenue && (
            <div className="revenue-dashboard">
              <div className="stats-grid">
                <div className="stat-card">
                  <div className="stat-icon">💵</div>
                  <div className="stat-info">
                    <span className="stat-value">{revenue.summary?.TotalDeposits?.toLocaleString() || 0}</span>
                    <span className="stat-label">Tổng nạp (coin)</span>
                  </div>
                </div>
                <div className="stat-card">
                  <div className="stat-icon">⭐</div>
                  <div className="stat-info">
                    <span className="stat-value">{revenue.summary?.PremiumRevenue?.toLocaleString() || 0}</span>
                    <span className="stat-label">Premium</span>
                  </div>
                </div>
                <div className="stat-card">
                  <div className="stat-icon">🚀</div>
                  <div className="stat-info">
                    <span className="stat-value">{revenue.summary?.BoostRevenue?.toLocaleString() || 0}</span>
                    <span className="stat-label">Boost Post</span>
                  </div>
                </div>
                <div className="stat-card">
                  <div className="stat-icon">🎁</div>
                  <div className="stat-info">
                    <span className="stat-value">{revenue.summary?.GiftFees?.toLocaleString() || 0}</span>
                    <span className="stat-label">Phí quà tặng</span>
                  </div>
                </div>
              </div>

              <div className="charts-section">
                <div className="chart-card">
                  <h3>📈 Doanh thu theo ngày</h3>
                  <ResponsiveContainer width="100%" height={300}>
                    <LineChart data={revenue.dailyRevenue || []}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#333" />
                      <XAxis dataKey="Date" stroke="#888" tickFormatter={(v) => { const d = new Date(v); d.setHours(d.getHours() - 7); return d.toLocaleDateString('vi-VN', {day: '2-digit', month: '2-digit'}); }} />
                      <YAxis stroke="#888" />
                      <Tooltip contentStyle={{ background: '#1a1a2e', border: 'none' }} />
                      <Line type="monotone" dataKey="Deposits" stroke="#4ade80" name="Nạp tiền" />
                      <Line type="monotone" dataKey="Services" stroke="#60a5fa" name="Dịch vụ" />
                      <Line type="monotone" dataKey="Fees" stroke="#f59e0b" name="Phí" />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="recent-card">
                <h3>🏆 Top người chi tiêu</h3>
                <table>
                  <thead>
                    <tr>
                      <th>User</th>
                      <th>Đã chi</th>
                      <th>Số dư</th>
                    </tr>
                  </thead>
                  <tbody>
                    {revenue.topSpenders?.map(u => (
                      <tr key={u.UserId}>
                        <td>
                          <div className="user-cell">
                            <img src={getAvatarUrl(u.Avatar, u.UserId)} alt="" />
                            <span>{u.FullName}</span>
                          </div>
                        </td>
                        <td>{u.TotalSpent?.toLocaleString()} coin</td>
                        <td>{u.Balance?.toLocaleString()} coin</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Payouts */}
          {activeTab === 'payouts' && (
            <div className="payouts-section">
              {payoutStats && (
                <div className="payout-stats">
                  <div className="stat-item pending">
                    <span className="count">{payoutStats.Pending}</span>
                    <span className="label">Chờ duyệt</span>
                  </div>
                  <div className="stat-item">
                    <span className="count">{payoutStats.Approved}</span>
                    <span className="label">Đã duyệt</span>
                  </div>
                  <div className="stat-item success">
                    <span className="count">{payoutStats.Completed}</span>
                    <span className="label">Hoàn thành</span>
                  </div>
                  <div className="stat-item warning">
                    <span className="count">{payoutStats.PendingAmount?.toLocaleString()}</span>
                    <span className="label">Coin chờ rút</span>
                  </div>
                </div>
              )}

              <table>
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Số tiền</th>
                    <th>Phí</th>
                    <th>Thực nhận</th>
                    <th>Ngân hàng</th>
                    <th>Trạng thái</th>
                    <th>Hành động</th>
                  </tr>
                </thead>
                <tbody>
                  {payouts.length > 0 ? payouts.map(p => (
                    <tr key={p.PayoutId}>
                      <td>
                        <div className="user-cell">
                          <img src={getAvatarUrl(p.Avatar, p.UserId)} alt="" />
                          <div>
                            <strong>{p.FullName}</strong>
                            <span>{p.Email}</span>
                          </div>
                        </div>
                      </td>
                      <td>{p.Amount?.toLocaleString()} coin</td>
                      <td>{p.Fee?.toLocaleString()} coin</td>
                      <td><strong>{p.NetAmount?.toLocaleString()} coin</strong></td>
                      <td>
                        <div>
                          <strong>{p.BankName}</strong>
                          <br /><small>{p.BankAccount}</small>
                          <br /><small>{p.AccountHolder}</small>
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${p.Status === 'pending' ? 'warning' : p.Status === 'completed' ? 'success' : ''}`}>
                          {p.Status}
                        </span>
                      </td>
                      <td>
                        {p.Status === 'pending' && (
                          <div className="actions">
                            <button onClick={() => handleApprovePayout(p.PayoutId)} className="btn-success">✅</button>
                            <button onClick={() => handleRejectPayout(p.PayoutId)} className="btn-danger">❌</button>
                          </div>
                        )}
                        {p.Status === 'approved' && (
                          <button onClick={() => handleCompletePayout(p.PayoutId)} className="btn-primary">💳 Đã chuyển</button>
                        )}
                      </td>
                    </tr>
                  )) : (
                    <tr><td colSpan="7" className="empty">Không có yêu cầu</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* Fraud Alerts */}
          {activeTab === 'fraud' && (
            <div className="fraud-section">
              <table>
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Loại</th>
                    <th>Mức độ</th>
                    <th>Mô tả</th>
                    <th>Risk Score</th>
                    <th>Hành động</th>
                  </tr>
                </thead>
                <tbody>
                  {fraudAlerts.length > 0 ? fraudAlerts.map(a => (
                    <tr key={a.AlertId}>
                      <td>
                        <div className="user-cell">
                          <img src={getAvatarUrl(a.Avatar, a.UserId)} alt="" />
                          <div>
                            <strong>{a.FullName}</strong>
                            <span>{a.Email}</span>
                            {a.IsLocked && <span className="badge danger">Ví đã khóa</span>}
                          </div>
                        </div>
                      </td>
                      <td>{a.AlertType}</td>
                      <td>
                        <span className={`badge ${a.Severity === 'critical' ? 'danger' : a.Severity === 'high' ? 'warning' : ''}`}>
                          {a.Severity}
                        </span>
                      </td>
                      <td>{a.Description}</td>
                      <td>
                        <div className="risk-score" style={{ color: a.RiskScore > 70 ? '#ef4444' : a.RiskScore > 40 ? '#f59e0b' : '#4ade80' }}>
                          {a.RiskScore}/100
                        </div>
                      </td>
                      <td>
                        <div className="actions">
                          <button onClick={() => handleResolveFraud(a.AlertId, 'lock_wallet')} className="btn-warning">🔒 Khóa ví</button>
                          <button onClick={() => handleResolveFraud(a.AlertId, 'suspend_account')} className="btn-danger">🚫 Khóa TK</button>
                          <button onClick={() => handleResolveFraud(a.AlertId, 'false_positive')} className="btn-secondary">✅ Bỏ qua</button>
                        </div>
                      </td>
                    </tr>
                  )) : (
                    <tr><td colSpan="6" className="empty">Không có cảnh báo</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* Ads Review */}
          {activeTab === 'ads' && (
            <div className="ads-section">
              <table>
                <thead>
                  <tr>
                    <th>Advertiser</th>
                    <th>Tên chiến dịch</th>
                    <th>Loại</th>
                    <th>Ngân sách</th>
                    <th>Thời gian</th>
                    <th>Hành động</th>
                  </tr>
                </thead>
                <tbody>
                  {ads.length > 0 ? ads.map(ad => (
                    <tr key={ad.CampaignId}>
                      <td>
                        <div>
                          <strong>{ad.AdvertiserName}</strong>
                          <br /><small>{ad.AdvertiserEmail}</small>
                        </div>
                      </td>
                      <td>{ad.Name}</td>
                      <td><span className="badge">{ad.Type}</span></td>
                      <td>{ad.Budget?.toLocaleString()} coin</td>
                      <td>
                        {ad.StartDate && formatDate(ad.StartDate)} - 
                        {ad.EndDate && formatDate(ad.EndDate)}
                      </td>
                      <td>
                        <div className="actions">
                          <button onClick={() => handleReviewAd(ad.CampaignId, 'approve')} className="btn-success">✅ Duyệt</button>
                          <button onClick={() => handleReviewAd(ad.CampaignId, 'reject')} className="btn-danger">❌ Từ chối</button>
                        </div>
                      </td>
                    </tr>
                  )) : (
                    <tr><td colSpan="6" className="empty">Không có quảng cáo chờ duyệt</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default Finance;
