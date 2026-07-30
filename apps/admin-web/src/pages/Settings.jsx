import { useState, useEffect, useMemo } from 'react';
import api from '../services/api';
import { getAvatarUrl, formatDate, formatTime } from '../utils/url';
import { useAuth } from '../context/AuthContext';
import { hasPermission, isSuperAdmin } from '../utils/permissions';

const Settings = () => {
  const { admin } = useAuth();
  const [activeTab, setActiveTab] = useState(null);
  const [settings, setSettings] = useState({});
  const [bannedWords, setBannedWords] = useState([]);
  const [newWord, setNewWord] = useState('');
  const [admins, setAdmins] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [notification, setNotification] = useState({ title: '', content: '', targetType: 'all' });
  const [loading, setLoading] = useState(true);

  const availableTabs = useMemo(() => {
    const tabs = [];
    if (hasPermission(admin, 'manage_settings')) {
      tabs.push(
        { id: 'general', label: 'Cài đặt chung' },
        { id: 'moderation', label: 'Auto-Moderation' }
      );
    }
    if (hasPermission(admin, 'send_notifications')) {
      tabs.push({ id: 'notification', label: 'Thông báo hệ thống' });
    }
    if (isSuperAdmin(admin)) {
      tabs.push(
        { id: 'admins', label: 'Quản lý Admin' },
        { id: 'audit', label: 'Audit Logs' }
      );
    }
    return tabs;
  }, [admin]);

  useEffect(() => {
    if (!availableTabs.some((tab) => tab.id === activeTab)) {
      setActiveTab(availableTabs[0]?.id || null);
    }
  }, [activeTab, availableTabs]);

  useEffect(() => {
    if (activeTab) fetchData();
  }, [activeTab]);

  const fetchData = async () => {
    setLoading(true);
    try {
      if (activeTab === 'general') {
        const res = await api.get('/admin/settings');
        setSettings(res.data.settings);
      } else if (activeTab === 'moderation') {
        const res = await api.get('/admin/settings/banned-words');
        setBannedWords(res.data.bannedWords);
      } else if (activeTab === 'admins') {
        const res = await api.get('/admin/settings/admins');
        setAdmins(res.data.admins);
      } else if (activeTab === 'audit') {
        const res = await api.get('/admin/dashboard/audit-logs');
        setAuditLogs(res.data.logs);
      }
    } catch (error) {
      console.error('Fetch settings error:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveSettings = async () => {
    try {
      await api.put('/admin/settings', { settings });
      alert('Đã lưu cài đặt');
    } catch (error) {
      alert('Lỗi: ' + error.response?.data?.message);
    }
  };

  const handleAddBannedWord = async () => {
    if (!newWord.trim()) return;
    const updated = [...bannedWords, newWord.trim()];
    try {
      await api.put('/admin/settings/banned-words', { words: updated });
      setBannedWords(updated);
      setNewWord('');
    } catch (error) {
      alert('Lỗi: ' + error.response?.data?.message);
    }
  };

  const handleRemoveBannedWord = async (word) => {
    const updated = bannedWords.filter(w => w !== word);
    try {
      await api.put('/admin/settings/banned-words', { words: updated });
      setBannedWords(updated);
    } catch (error) {
      alert('Lỗi: ' + error.response?.data?.message);
    }
  };

  const handleSendNotification = async () => {
    if (!notification.title || !notification.content) {
      alert('Vui lòng nhập tiêu đề và nội dung');
      return;
    }
    try {
      const res = await api.post('/admin/settings/send-notification', notification);
      alert(res.data.message);
      setNotification({ title: '', content: '', targetType: 'all' });
    } catch (error) {
      alert('Lỗi: ' + error.response?.data?.message);
    }
  };

  const handleRemoveAdmin = async (adminId) => {
    if (!confirm('Xóa quyền admin này?')) return;
    try {
      await api.delete(`/admin/settings/admins/${adminId}`);
      fetchData();
      alert('Đã xóa');
    } catch (error) {
      alert('Lỗi: ' + error.response?.data?.message);
    }
  };

  return (
    <div className="settings-page">
      <h1>⚙️ Cài đặt hệ thống</h1>

      {/* Tabs */}
      <div className="tabs">
        {availableTabs.map((tab) => (
          <button
            key={tab.id}
            className={activeTab === tab.id ? 'active' : ''}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? <div className="loading">Đang tải...</div> : (
        <div className="tab-content">
          {/* General Settings */}
          {activeTab === 'general' && (
            <div className="settings-form">
              <div className="form-group">
                <label>Tên ứng dụng</label>
                <input 
                  type="text" 
                  value={settings.app_name || ''} 
                  onChange={(e) => setSettings({...settings, app_name: e.target.value})}
                />
              </div>
              <div className="form-group">
                <label>Độ dài tối đa bài viết</label>
                <input 
                  type="number" 
                  value={settings.max_post_length || ''} 
                  onChange={(e) => setSettings({...settings, max_post_length: e.target.value})}
                />
              </div>
              <div className="form-group">
                <label>Kích thước file tối đa (bytes)</label>
                <input 
                  type="number" 
                  value={settings.max_file_size || ''} 
                  onChange={(e) => setSettings({...settings, max_file_size: e.target.value})}
                />
              </div>
              <div className="form-group">
                <label>Thời gian story (giờ)</label>
                <input 
                  type="number" 
                  value={settings.story_duration_hours || ''} 
                  onChange={(e) => setSettings({...settings, story_duration_hours: e.target.value})}
                />
              </div>
              <div className="form-group">
                <label>Chế độ bảo trì</label>
                <select 
                  value={settings.maintenance_mode || '0'} 
                  onChange={(e) => setSettings({...settings, maintenance_mode: e.target.value})}
                >
                  <option value="0">Tắt</option>
                  <option value="1">Bật</option>
                </select>
              </div>
              <button onClick={handleSaveSettings} className="btn-primary">💾 Lưu cài đặt</button>
            </div>
          )}

          {/* Auto-Moderation */}
          {activeTab === 'moderation' && (
            <div className="moderation-settings">
              <h3>Từ khóa cấm</h3>
              <p className="hint">Các từ này sẽ tự động bị lọc trong bài viết và bình luận</p>
              
              <div className="add-word">
                <input 
                  type="text" 
                  placeholder="Thêm từ khóa cấm..." 
                  value={newWord}
                  onChange={(e) => setNewWord(e.target.value)}
                  onKeyPress={(e) => e.key === 'Enter' && handleAddBannedWord()}
                />
                <button onClick={handleAddBannedWord}>+ Thêm</button>
              </div>

              <div className="banned-words-list">
                {bannedWords.length > 0 ? bannedWords.map((word, i) => (
                  <span key={i} className="word-tag">
                    {word}
                    <button onClick={() => handleRemoveBannedWord(word)}>×</button>
                  </span>
                )) : <p className="empty">Chưa có từ khóa cấm</p>}
              </div>
            </div>
          )}

          {/* Global Notification */}
          {activeTab === 'notification' && (
            <div className="notification-form">
              <h3>Gửi thông báo hệ thống</h3>
              <div className="form-group">
                <label>Tiêu đề</label>
                <input 
                  type="text" 
                  placeholder="Tiêu đề thông báo"
                  value={notification.title}
                  onChange={(e) => setNotification({...notification, title: e.target.value})}
                />
              </div>
              <div className="form-group">
                <label>Nội dung</label>
                <textarea 
                  placeholder="Nội dung thông báo..."
                  value={notification.content}
                  onChange={(e) => setNotification({...notification, content: e.target.value})}
                  rows={4}
                />
              </div>
              <div className="form-group">
                <label>Đối tượng nhận</label>
                <select 
                  value={notification.targetType}
                  onChange={(e) => setNotification({...notification, targetType: e.target.value})}
                >
                  <option value="all">Tất cả người dùng</option>
                  <option value="active">Người dùng đang online</option>
                </select>
              </div>
              <button onClick={handleSendNotification} className="btn-primary">📢 Gửi thông báo</button>
            </div>
          )}

          {/* Admin Management */}
          {activeTab === 'admins' && (
            <div className="admins-list">
              <h3>Danh sách Admin</h3>
              <table>
                <thead>
                  <tr>
                    <th>Admin</th>
                    <th>Email</th>
                    <th>Vai trò</th>
                    <th>Ngày tạo</th>
                    <th>Hành động</th>
                  </tr>
                </thead>
                <tbody>
                  {admins.map(admin => (
                    <tr key={admin.AdminId}>
                      <td>
                        <div className="user-cell">
                          <img src={getAvatarUrl(admin.Avatar, admin.UserId)} alt="" />
                          <span>{admin.FullName}</span>
                        </div>
                      </td>
                      <td>{admin.Email}</td>
                      <td><span className="badge">{admin.Role}</span></td>
                      <td>{formatDate(admin.CreatedAt)}</td>
                      <td>
                        <button onClick={() => handleRemoveAdmin(admin.AdminId)} className="btn-danger">🗑️</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Audit Logs */}
          {activeTab === 'audit' && (
            <div className="audit-logs">
              <h3>Lịch sử thao tác Admin</h3>
              <table>
                <thead>
                  <tr>
                    <th>Thời gian</th>
                    <th>Admin</th>
                    <th>Hành động</th>
                    <th>Đối tượng</th>
                    <th>IP</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.length > 0 ? auditLogs.map(log => (
                    <tr key={log.AuditId}>
                      <td>{formatTime(log.CreatedAt)}</td>
                      <td>{log.AdminName || 'System'}</td>
                      <td><span className="badge">{log.Action}</span></td>
                      <td>{log.EntityType} #{log.EntityId}</td>
                      <td><code>{log.IpAddress}</code></td>
                    </tr>
                  )) : (
                    <tr><td colSpan="5" className="empty">Chưa có log</td></tr>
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

export default Settings;
