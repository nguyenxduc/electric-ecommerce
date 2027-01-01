import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { FlaskConical, IdCard, Camera, Loader2 } from 'lucide-react'
import { apiErrorMessage } from '../../lib/apiError'
import { useCompleteMockVerification } from '../hooks/useShopVerification'

type Outcome = 'accepted' | 'declined' | 'review'

const OUTCOMES: { value: Outcome; label: string; hint: string }[] = [
  { value: 'accepted', label: 'Pass', hint: 'Approved automatically, or sent to an admin on a public server' },
  { value: 'declined', label: 'Fail', hint: 'Application is rejected with a reason' },
  { value: 'review', label: 'Suspicious', hint: 'Stays in review for an admin' }
]

// Anh chi xem truoc trong trinh duyet (object URL), khong gui len server
const PhotoPicker = ({ label, icon, testId }: { label: string; icon: React.ReactNode; testId: string }) => {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  return (
    <label className="flex-1 border-2 border-dashed border-gray-200 rounded-xl p-4 flex flex-col items-center justify-center gap-2 cursor-pointer hover:border-indigo-300 min-h-40">
      {url ? (
        <img src={url} alt={label} className="max-h-32 rounded-lg object-contain" />
      ) : (
        <>
          {icon}
          <span className="text-sm text-gray-600">{label}</span>
        </>
      )}
      <input
        type="file"
        accept="image/*"
        className="hidden"
        data-testid={testId}
        onChange={e => {
          const f = e.target.files?.[0]
          if (f) setUrl(URL.createObjectURL(f))
        }}
      />
    </label>
  )
}

/** Trang xac minh danh tinh gia lap (KYC_PROVIDER=mock) de demo khong can Shufti. */
const KycMock = () => {
  const { reference = '' } = useParams()
  const navigate = useNavigate()
  const [outcome, setOutcome] = useState<Outcome>('accepted')
  const [reason, setReason] = useState('')
  const complete = useCompleteMockVerification()

  const submit = () =>
    complete.mutate(
      { reference, outcome, reason: reason.trim() || undefined },
      {
        onSuccess: () => {
          toast.success('Verification submitted')
          navigate('/profile?tab=seller')
        },
        onError: err => toast.error(apiErrorMessage(err, 'Could not submit verification'))
      }
    )

  return (
    <div className="max-w-2xl mx-auto px-4 py-10">
      <div className="mb-6 flex items-center gap-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 px-4 py-3 text-sm">
        <FlaskConical className="w-4 h-4 shrink-0" />
        Simulation mode: no real identity check is made and your photos never leave this browser.
      </div>

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 space-y-6">
        <div>
          <h1 className="text-xl font-semibold">Verify your identity</h1>
          <p className="text-sm text-gray-500 mt-1">Upload a photo of your ID card or passport and a selfie.</p>
        </div>

        <div className="flex flex-col sm:flex-row gap-4">
          <PhotoPicker label="ID card or passport" icon={<IdCard className="w-8 h-8 text-gray-400" />} testId="kyc-doc" />
          <PhotoPicker label="Selfie" icon={<Camera className="w-8 h-8 text-gray-400" />} testId="kyc-selfie" />
        </div>

        <fieldset>
          <legend className="text-sm font-medium mb-2">Simulated result</legend>
          <div className="grid sm:grid-cols-3 gap-2">
            {OUTCOMES.map(o => (
              <label
                key={o.value}
                className={`border rounded-xl px-3 py-2 cursor-pointer text-sm ${outcome === o.value ? 'border-indigo-500 bg-indigo-50' : 'border-gray-200'}`}
              >
                <input
                  type="radio"
                  name="outcome"
                  value={o.value}
                  checked={outcome === o.value}
                  onChange={() => setOutcome(o.value)}
                  className="mr-2"
                />
                <span className="font-medium">{o.label}</span>
                <span className="block text-xs text-gray-500 mt-0.5">{o.hint}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {outcome !== 'accepted' && (
          <input
            value={reason}
            onChange={e => setReason(e.target.value)}
            maxLength={200}
            placeholder={outcome === 'declined' ? 'Reason, e.g. Document expired' : 'Note for the admin (optional)'}
            className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm"
          />
        )}

        <button
          type="button"
          onClick={submit}
          disabled={complete.isPending || !reference}
          className="w-full inline-flex justify-center items-center gap-2 px-4 py-2.5 rounded-lg bg-indigo-600 text-white font-medium hover:bg-indigo-700 disabled:opacity-60"
        >
          {complete.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
          Submit verification
        </button>
      </div>
    </div>
  )
}

export default KycMock
