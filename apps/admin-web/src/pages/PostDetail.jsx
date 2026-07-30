import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api from '../services/api';
import { formatTime, formatDate, getAvatarUrl, getMediaUrl } from '../utils/url';
import { useAuth } from '../context/AuthContext';
import { hasPermission } from '../utils/permissions';

const PostDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { admin } = useAuth();
  const canManageComments = hasPermission(admin, 'delete_comments');
  const [post, setPost] = useState(null);
  const [media, setMedia] = useState([]);
  const [reports, setReports] = useState([]);
  const [comments, setComments] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchPost();
  }, [id]);

  const fetchPost = async () => {
    setLoading(true);
    try {
      const postRes = await api.get(`/admin/posts/${id}`);
      setPost(postRes.data.post);
      setMedia(postRes.data.media || []);
      setReports(postRes.data.reports || []);

      if (canManageComments) {
        const commentsRes = await api.get(`/admin/posts/${id}/comments`);
        setComments(commentsRes.data.comments || []);
      } else {
        setComments([]);
      }
    } catch (error) {
      console.error('Error:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async () => {
    const reason = prompt('Lý do xóa bài viết:');
    if (!reason?.trim()) return;
    try {
      await api.delete(`/admin/posts/${id}`, { data: { reason: reason.trim() } });
      navigate('/posts');
    } catch (error) {
      alert(error.response?.data?.message || 'Lỗi');
    }
  };

  const handleRestore = async () => {
    try {
      await api.post(`/admin/posts/${id}/restore`);
      fetchPost();
    } catch (error) {
      alert(error.response?.data?.message || 'Lỗi');
    }
  };

  const handleDeleteComment = async (commentId) => {
    if (!confirm('Xóa comment này?')) return;
    try {
      await api.delete(`/admin/posts/comments/${commentId}`);
      fetchPost();
    } catch (error) {
      alert(error.response?.data?.message || 'Lỗi');
    }
  };

  if (loading) return <div className="loading">Đang tải...</div>;
  if (!post) return <div className="error">Không tìm thấy bài viết</div>;

  return (
    <div className="post-detail">
      <button onClick={() => navigate(-1)} className="back-btn">← Quay lại</button>

      <div className="post-detail-card">
        <div className="post-header">
          <img src={getAvatarUrl(post.Avatar, post.UserId)} alt="" />
          <div>
            <strong>{post.FullName}</strong>
            <span>@{post.Username} • {post.Email}</span>
            <time>{formatTime(post.CreatedAt)}</time>
          </div>
          <div className="post-status">
            <span className={`status ${post.IsDeleted ? 'deleted' : 'active'}`}>
              {post.IsDeleted ? '🗑️ Đã xóa' : '✅ Đang hiển thị'}
            </span>
            <span className="privacy">{post.Privacy}</span>
          </div>
        </div>

        <div className="post-content">
          {post.Content}
        </div>

        {media.length > 0 && (
          <div className="post-media-grid">
            {media.map(m => (
              <div key={m.MediaId} className="media-item">
                {m.MediaType === 'image' ? (
                  <img src={getMediaUrl(m.MediaUrl)} alt="" />
                ) : (
                  <video src={getMediaUrl(m.MediaUrl)} controls />
                )}
              </div>
            ))}
          </div>
        )}

        <div className="post-stats">
          <span>❤️ {post.ReactionCount} reactions</span>
          <span>💬 {post.CommentCount} comments</span>
        </div>

        <div className="post-actions">
          {post.IsDeleted ? (
            <button onClick={handleRestore} className="btn-restore">♻️ Khôi phục</button>
          ) : (
            <button onClick={handleDelete} className="btn-delete">🗑️ Xóa bài viết</button>
          )}
        </div>
      </div>

      {reports.length > 0 && (
        <div className="reports-section">
          <h3>🚨 Báo cáo ({reports.length})</h3>
          <table className="data-table">
            <thead>
              <tr>
                <th>Người báo cáo</th>
                <th>Loại</th>
                <th>Lý do</th>
                <th>Trạng thái</th>
                <th>Ngày</th>
              </tr>
            </thead>
            <tbody>
              {reports.map(r => (
                <tr key={r.ReportId}>
                  <td>{r.ReporterName}</td>
                  <td><span className="badge">{r.ReportType}</span></td>
                  <td>{r.Reason || '-'}</td>
                  <td><span className={`status ${r.Status}`}>{r.Status}</span></td>
                  <td>{formatDate(r.CreatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {canManageComments ? (
        <div className="comments-section">
          <h3>💬 Comments ({comments.length})</h3>
          {comments.map(c => (
            <div key={c.CommentId} className={`comment-item ${c.IsDeleted ? 'deleted' : ''}`}>
              <img src={getAvatarUrl(c.Avatar, c.UserId)} alt="" />
              <div className="comment-content">
                <strong>{c.FullName}</strong>
                <p>{c.Content}</p>
                <time>{formatTime(c.CreatedAt)}</time>
              </div>
              {!c.IsDeleted && (
                <button onClick={() => handleDeleteComment(c.CommentId)} className="btn-delete-small">🗑️</button>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="comments-section">
          <p>Bạn không có quyền xem hoặc quản lý bình luận của bài viết này.</p>
        </div>
      )}
    </div>
  );
};

export default PostDetail;
