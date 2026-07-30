export const getViewportMetrics = (
  windowHeight,
  visualViewportHeight = windowHeight,
  visualViewportOffsetTop = 0
) => {
  const safeWindowHeight = Math.max(0, Number(windowHeight) || 0)
  const safeVisibleHeight = Math.max(0, Number(visualViewportHeight) || safeWindowHeight)
  const safeOffsetTop = Math.max(0, Number(visualViewportOffsetTop) || 0)
  const keyboardInset = Math.max(0, safeWindowHeight - safeVisibleHeight - safeOffsetTop)

  return {
    visibleHeight: Math.round(safeVisibleHeight),
    keyboardInset: Math.round(keyboardInset),
    keyboardOpen: keyboardInset > 120
  }
}

export const getOptimizedDimensions = (width, height, maxEdge = 2048) => {
  const safeWidth = Math.max(1, Number(width) || 1)
  const safeHeight = Math.max(1, Number(height) || 1)
  const safeMaxEdge = Math.max(1, Number(maxEdge) || 1)
  const scale = Math.min(1, safeMaxEdge / Math.max(safeWidth, safeHeight))

  return {
    width: Math.max(1, Math.round(safeWidth * scale)),
    height: Math.max(1, Math.round(safeHeight * scale))
  }
}

export const calculateUnreadMessages = (conversations) => (
  Array.isArray(conversations)
    ? conversations.reduce((total, conversation) => (
        total + Math.max(0, Number(conversation?.UnreadCount) || 0)
      ), 0)
    : 0
)

export const shouldLoadAdjacentMedia = (index, activeIndex, radius = 1) => (
  Math.abs(Number(index) - Number(activeIndex)) <= Math.max(0, Number(radius) || 0)
)
