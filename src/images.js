const MAX_EDGE = 1600

export async function prepareImage(file) {
  const looksLikeImage = file.type.startsWith('image/') || /\.(heic|heif|jpe?g|png|gif|webp)$/i.test(file.name)
  if (!looksLikeImage) throw new Error('Choose a photo.')

  let bitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    if (file.size > 8 * 1024 * 1024) throw new Error('That photo is larger than 8 MB.')
    if (!/^image\/(jpeg|png|gif|webp)$/.test(file.type)) {
      throw new Error('This photo format is not supported here. Try a JPG or PNG.')
    }
    return file
  }

  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { alpha: false })
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close?.()
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82))
  if (!blob) throw new Error('Could not read that photo.')
  return new File([blob], 'photo.jpg', { type: 'image/jpeg' })
}
