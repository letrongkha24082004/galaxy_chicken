const ALLOWED_NOTIFICATION_TARGETS = new Set(['all', 'active'])
const MAX_NOTIFICATION_TITLE_LENGTH = 100
const MAX_NOTIFICATION_CONTENT_LENGTH = 500

const validateSystemNotification = (body) => {
  const title = typeof body?.title === 'string' ? body.title.trim() : ''
  const content = typeof body?.content === 'string' ? body.content.trim() : ''
  const targetType = typeof body?.targetType === 'string' ? body.targetType.trim() : ''

  if (!title || !content) {
    return { error: 'Tiêu đề và nội dung là bắt buộc' }
  }
  if (!ALLOWED_NOTIFICATION_TARGETS.has(targetType)) {
    return { error: 'targetType chỉ được là all hoặc active' }
  }
  if (title.length > MAX_NOTIFICATION_TITLE_LENGTH) {
    return { error: `Tiêu đề không được vượt quá ${MAX_NOTIFICATION_TITLE_LENGTH} ký tự` }
  }

  const notificationContent = `${title}: ${content}`
  if (notificationContent.length > MAX_NOTIFICATION_CONTENT_LENGTH) {
    return {
      error: `Tổng độ dài tiêu đề và nội dung không được vượt quá ${MAX_NOTIFICATION_CONTENT_LENGTH} ký tự`
    }
  }

  return { title, content, targetType, notificationContent }
}

module.exports = {
  ALLOWED_NOTIFICATION_TARGETS,
  MAX_NOTIFICATION_CONTENT_LENGTH,
  MAX_NOTIFICATION_TITLE_LENGTH,
  validateSystemNotification
}
