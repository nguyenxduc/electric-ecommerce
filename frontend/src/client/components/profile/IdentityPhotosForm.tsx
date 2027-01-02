import { useState } from 'react'
import { toast } from 'sonner'
import { Camera, Loader2 } from 'lucide-react'
import { apiErrorMessage } from '../../../lib/apiError'
import { useSendIdentityPhotos } from '../../hooks/useShopVerification'

const MAX_MB = 8
const PHOTOS = [
  { key: 'front', label: 'ID card or passport, front', required: true },
  { key: 'back', label: 'ID card, back (not for a passport)', required: false },
  { key: 'selfie', label: 'Selfie holding the document', required: true }
] as const
type Key = (typeof PHOTOS)[number]['key']

/** Photos an admin compares before the shop opens. */
export default function IdentityPhotosForm() {
  const send = useSendIdentityPhotos()
  const [files, setFiles] = useState<Partial<Record<Key, File>>>({})
  const pick = (key: Key, input: HTMLInputElement) => {
    const file = input.files?.[0]
    if (file && file.size > MAX_MB * 1024 * 1024) {
      input.value = ''
      toast.error(`Each photo must be ${MAX_MB}MB or smaller`)
      return setFiles(f => ({ ...f, [key]: undefined }))
    }
    setFiles(f => ({ ...f, [key]: file }))
  }
  return (
    <form
      data-testid="kyc-card"
      className="border rounded-xl px-4 py-4 bg-indigo-50 border-indigo-200 text-indigo-900 space-y-3"
      onSubmit={e => {
        e.preventDefault()
        if (!files.front || !files.selfie) return
        send.mutate(
          { front: files.front, back: files.back, selfie: files.selfie },
          {
            onSuccess: () => toast.success('Photos sent, an admin will check them'),
            onError: err => toast.error(apiErrorMessage(err, 'Could not send the photos'))
          }
        )
      }}
    >
      <div>
        <p className="font-medium">Verify your identity to get your shop approved</p>
        <p className="text-sm mt-1">Send clear photos where the name and the face can be read. JPG, PNG or WebP.</p>
      </div>
      {PHOTOS.map(p => (
        <label key={p.key} className="block text-sm">
          {p.label}
          <input
            type="file"
            required={p.required}
            accept="image/jpeg,image/png,image/webp"
            className="mt-1 block w-full text-sm file:mr-3 file:rounded file:border-0 file:bg-white file:px-3 file:py-1.5"
            onChange={e => pick(p.key, e.currentTarget)}
          />
        </label>
      ))}
      <p className="text-xs text-indigo-800">
        Only the marketplace's admins can open these photos, to check who runs the shop. They are deleted if your
        application is refused or your account is deleted.
      </p>
      <button
        type="submit"
        disabled={send.isPending}
        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-60"
      >
        {send.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
        {send.isPending ? 'Sending...' : 'Send photos'}
      </button>
    </form>
  )
}
