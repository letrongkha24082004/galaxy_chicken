const OPTIMIZABLE_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const COMPRESSION_THRESHOLD = 1.5 * 1024 * 1024
const MAX_IMAGE_EDGE = 2048

const getOutputName = (name, mimeType) => {
  const baseName = name.replace(/\.[^.]+$/, '')
  const extension = mimeType === 'image/webp' ? 'webp' : mimeType === 'image/png' ? 'png' : 'jpg'
  return `${baseName}.${extension}`
}

const loadImage = async (file) => {
  if ('createImageBitmap' in window) {
    return createImageBitmap(file, { imageOrientation: 'from-image' })
  }

  const objectUrl = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.decoding = 'async'
    image.src = objectUrl
    await image.decode()
    return image
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

/**
 * Compresses only large, static images. Video, GIF and small images are kept
 * byte-for-byte so existing upload behavior and visual quality remain intact.
 */
export async function prepareMediaForUpload(file) {
  if (
    !file ||
    !OPTIMIZABLE_IMAGE_TYPES.has(file.type) ||
    file.size < COMPRESSION_THRESHOLD
  ) {
    return file
  }

  try {
    const image = await loadImage(file)
    const sourceWidth = image.width || image.naturalWidth
    const sourceHeight = image.height || image.naturalHeight
    const { width, height } = getOptimizedDimensions(sourceWidth, sourceHeight, MAX_IMAGE_EDGE)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height

    const context = canvas.getContext('2d', { alpha: file.type !== 'image/jpeg' })
    if (!context) return file

    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, 0, 0, width, height)
    image.close?.()

    // Preserve PNG transparency and compatibility with older upload endpoints.
    const outputType = file.type === 'image/png' ? 'image/png' : file.type === 'image/webp' ? 'image/webp' : 'image/jpeg'
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, outputType, 0.86))

    if (!blob || blob.size >= file.size) return file

    return new File([blob], getOutputName(file.name, blob.type), {
      type: blob.type,
      lastModified: file.lastModified
    })
  } catch (error) {
    console.warn('Không thể tối ưu ảnh trước khi tải lên, giữ file gốc:', error)
    return file
  }
}
import { getOptimizedDimensions } from './mobileExperience'
