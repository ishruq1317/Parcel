// Photos are checked, scaled down and re-encoded in the browser before they are uploaded.
// Re-encoding through a canvas keeps the pixels and nothing else: no EXIF, so no GPS position, camera or date.

export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const MAX_PHOTOS = 10
const MAX_ORIGINAL_BYTES = 15 * 1024 * 1024
const MAX_SIDE = 1600
/** The storage bucket refuses anything larger. */
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024

export const DOCUMENT_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024

export interface PreparedImage {
  blob: Blob
  width: number
  height: number
}

/** Throws an Error whose message is an i18n key saying what is wrong with the file. */
export async function prepareImage(file: File): Promise<PreparedImage> {
  if (!PHOTO_TYPES.includes(file.type)) throw new Error('errors.photoType')
  if (file.size > MAX_ORIGINAL_BYTES) throw new Error('errors.photoSize')
  let bitmap: ImageBitmap
  try {
    // The file's name and type are only a claim; decoding it is the real check.
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new Error('errors.photoRead')
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const [width, height] = [Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale))]
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  // JPEG has no transparency: see-through parts of a PNG become white, not black.
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  for (const quality of [0.85, 0.7, 0.5]) {
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', quality))
    if (blob && blob.size <= MAX_UPLOAD_BYTES) return { blob, width, height }
  }
  throw new Error('errors.photoSize')
}

/** The i18n key of what is wrong with an ownership document, or null. */
export const documentError = (file: File) => (!DOCUMENT_TYPES.includes(file.type) ? 'errors.documentType' : file.size > MAX_DOCUMENT_BYTES ? 'errors.documentSize' : null)
