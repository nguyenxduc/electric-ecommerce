import { toast } from 'sonner'

// Same limits as the backend (upload.middleware.js)
export const MAX_IMAGES = 5
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_IMAGE_BYTES = 2 * 1024 * 1024

/** Keeps the files that can be uploaded, at most `room`; says why others are refused. */
export const acceptImages = (files: File[], room: number) => {
  const valid = files.filter(f => {
    if (!IMAGE_TYPES.includes(f.type)) {
      toast.error(`${f.name}: only JPG, PNG or WebP`)
      return false
    }
    if (f.size > MAX_IMAGE_BYTES) {
      toast.error(`${f.name}: must be 2MB or smaller`)
      return false
    }
    return true
  })
  if (valid.length > room) toast.error(`You can attach up to ${MAX_IMAGES} photos`)
  return valid.slice(0, Math.max(0, room))
}
