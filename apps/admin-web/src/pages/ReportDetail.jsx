import React, { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import api from '../services/api'
import { getAvatarUrl } from '../utils/url'
import './ReportDetail.css'

const formatDate = (value) => value
  ? new Intl.DateTimeFormat('vi-VN', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Ho_Chi_Minh'
    }).format(new Date(value))
  : '—'

function ReportDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [processing, setProcessing] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    api.get(`/admin/reports/${id}`)
      .then((response) => setData(response.data))
      .catch((requestError) => setError(requestError.response?.data?.message || 'Không thể tải báo cáo'))
      .finally(() => setLoading(false))
  }, [id])

  const resolve = async (action) => {
    const resolution = window.prompt('Ghi chú xử lý (có thể để trống):') || ''
    setProcessing(true)
    setError('')
    try {
      await api.post(`/admin/reports/${id}/resolve`, { action, resolution })
      navigate('/reports')
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Không thể xử lý báo cáo')
      setProcessing(false)
    }
  }

  if (loading) return <div className="loading">Đang tải...</div>
  if (error && !data) return <div className="error-message">{error}</div>

  const report = data.report
  const content = data.content?.data

  return (
    <div className="report-detail-page">
      <div className="page-header report-detail-header">
        <div>
          <Link to="/reports" className="report-back">← Hàng đợi báo cáo</Link>
          <h1>Báo cáo #{report.ReportId}</h1>
        </div>
        <span className={`badge ${report.Status === 'pending' ? 'warning' : 'success'}`}>
          {report.Status}
        </span>
      </div>

      {error && <div className="error-message">{error}</div>}

      <section className="report-detail-grid">
        <article className="report-detail-card">
          <h2>Thông tin báo cáo</h2>
          <dl>
            <div><dt>Loại</dt><dd>{report.ReportType}</dd></div>
            <div><dt>Lý do</dt><dd>{report.Reason || '—'}</dd></div>
            <div><dt>Thời gian</dt><dd>{formatDate(report.CreatedAt)}</dd></div>
            <div><dt>Người báo cáo</dt><dd>{report.ReporterName || '—'}</dd></div>
          </dl>
        </article>

        <article className="report-detail-card">
          <h2>Người bị báo cáo</h2>
          {report.ReportedUserId ? (
            <Link to={`/users/${report.ReportedUserId}`} className="reported-user">
              <img src={getAvatarUrl(report.ReportedUserAvatar, report.ReportedUserId)} alt="" />
              <div>
                <strong>{report.ReportedUserName}</strong>
                <span>{report.ReportedUserEmail}</span>
              </div>
            </Link>
          ) : <p>Không gắn với người dùng cụ thể.</p>}
        </article>
      </section>

      <section className="report-detail-card">
        <h2>Nội dung bị báo cáo</h2>
        {content ? (
          <div className="reported-content">
            <p>{content.Content || 'Nội dung không có văn bản.'}</p>
            <small>ID: {content.PostId || content.CommentId || content.MessageId || content.StoryId}</small>
          </div>
        ) : <p>Nội dung không còn tồn tại.</p>}
      </section>

      <section className="report-detail-card">
        <h2>Lịch sử vi phạm gần đây</h2>
        {data.userViolations?.length ? (
          <div className="violation-list">
            {data.userViolations.map((violation) => (
              <div key={violation.ViolationId}>
                <strong>{violation.ViolationType}</strong>
                <span>{violation.Description}</span>
                <small>{formatDate(violation.CreatedAt)}</small>
              </div>
            ))}
          </div>
        ) : <p>Chưa có vi phạm trước đó.</p>}
      </section>

      {report.Status === 'pending' && (
        <div className="report-detail-actions">
          <button className="btn-danger" disabled={processing} onClick={() => resolve('delete')}>
            Xóa nội dung
          </button>
          <button className="btn-success" disabled={processing} onClick={() => resolve('keep')}>
            Giữ nội dung
          </button>
          <button className="btn-secondary" disabled={processing} onClick={() => resolve('reject')}>
            Từ chối báo cáo
          </button>
        </div>
      )}
    </div>
  )
}

export default ReportDetail
