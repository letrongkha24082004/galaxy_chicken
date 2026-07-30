import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import { formatDate, getAvatarUrl, getMediaUrl } from '../utils/url';

const Posts = () => {
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('active');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({});

  useEffect(() => {
    fetchPosts();
  }, [page, status]);

  const fetchPosts = async () => {
    setLoading(true);
    try {
      const params = { page, limit: 20, status };
      if (search) params.search = search;
      
      const res = await api.get('/admin/posts', { params });
      setPosts(res.data.posts);
      setPagination(res.data.pagination);
    } catch (error) {
      console.error('Error:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = (e) => {
    e.preventDefault();
    setPage(1);
    fetchPosts();
  };

  const handleDelete = async (postId) => {
    if (!confirm('Xóa bài viết này?')) return;
    try {
      await api.delete(`/admin/posts/${postId}`, { data: { reason: 'Vi phạm quy định' } });
      fetchPosts();
    } catch (error) {
      alert(error.response?.data?.message || 'Lỗi');
    }
  };

  const handleRestore = async (postId) => {
    try {
      await api.post(`/admin/posts/${postId}/restore`);
      fetchPosts();
    } catch (error) {
      alert(error.response?.data?.message || 'Lỗi');
    }
  };

  return (
    <div className="posts-page">
      <div className="page-header">
        <h1>Quản lý bài viết</h1>
      </div>

      <div className="filters">
        <form onSubmit={handleSearch} className="search-form">
          <input
            type="text"
            placeholder="Tìm theo nội dung..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button type="submit">🔍 Tìm</button>
        </form>

        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="active">Đang hiển thị</option>
          <option value="deleted">Đã xóa</option>
          <option value="">Tất cả</option>
        </select>
      </div>

      {loading ? (
        <div className="loading">Đang tải...</div>
      ) : (
        <>
          <div className="posts-grid">
            {posts.map(post => (
              <div key={post.PostId} className={`post-card ${post.IsDeleted ? 'deleted' : ''}`}>
                <div className="post-header">
                  <img src={getAvatarUrl(post.Avatar, post.UserId)} alt="" />
                  <div>
                    <strong>{post.FullName}</strong>
                    <span>@{post.Username}</span>
                  </div>
                  <time>{formatDate(post.CreatedAt)}</time>
                </div>
                
                <div className="post-content">
                  {post.Content?.substring(0, 200)}
                  {post.Content?.length > 200 && '...'}
                </div>

                {post.MediaUrl && (
                  <div className="post-media">
                    <img src={getMediaUrl(post.MediaUrl)} alt="" />
                  </div>
                )}

                <div className="post-stats">
                  <span>❤️ {post.ReactionCount}</span>
                  <span>💬 {post.CommentCount}</span>
                  {post.ReportCount > 0 && (
                    <span className="warning">🚨 {post.ReportCount} báo cáo</span>
                  )}
                </div>

                <div className="post-actions">
                  <Link to={`/posts/${post.PostId}`} className="btn-view">👁️ Chi tiết</Link>
                  {post.IsDeleted ? (
                    <button onClick={() => handleRestore(post.PostId)} className="btn-restore">♻️ Khôi phục</button>
                  ) : (
                    <button onClick={() => handleDelete(post.PostId)} className="btn-delete">🗑️ Xóa</button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="pagination">
            <button disabled={page === 1} onClick={() => setPage(p => p - 1)}>← Trước</button>
            <span>Trang {page}</span>
            <button disabled={posts.length < pagination.limit} onClick={() => setPage(p => p + 1)}>Sau →</button>
          </div>
        </>
      )}
    </div>
  );
};

export default Posts;
