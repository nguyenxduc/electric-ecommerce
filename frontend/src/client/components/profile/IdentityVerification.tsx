import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ScanFace, Loader2, ShieldAlert, RotateCcw } from 'lucide-react'
import { apiErrorMessage, apiErrorResponse } from '../../../lib/apiError'
import type { Shop } from '../../services/shopService'
import IdentityPhotosForm from './IdentityPhotosForm'
import { useMyShopVerification, useStartShopVerification } from '../../hooks/useShopVerification'

// Khoi "Xac minh danh tinh" cho shop dang cho duyet. Dat -> shop tu duoc duyet.
const IdentityVerification = ({ shop }: { shop: Shop }) => {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { data } = useMyShopVerification(shop.status === 'pending')
  const start = useStartShopVerification()

  // Ket qua ve (tu callback hoac hoi trang thai) lam doi trang thai shop -> tai lai shop
  useEffect(() => {
    if (data && data.shop_status !== shop.status) qc.invalidateQueries({ queryKey: ['my-shop'] })
  }, [data, shop.status, qc])

  if (!data || data.mode === 'off' || shop.status !== 'pending') return null
  const v = data.verification
  const errDetails = start.isError
    ? (apiErrorResponse(start.error)?.data?.details as { code?: string } | undefined)
    : undefined
  const unavailable = errDetails?.code === 'KYC_UNAVAILABLE'

  // Gia lap: trang noi bo; Shufti: tab moi, tab nay van mo va tu hoi ket qua moi 5 giay.
  // Tab phai mo NGAY trong click (Safari chan window.open sau await), roi moi gan URL.
  const openBlankTab = () => {
    const tab = window.open('', '_blank')
    if (tab) tab.opener = null
    return tab
  }
  const openUrl = (url: string, preopened?: Window | null) => {
    if (url.startsWith('/')) {
      preopened?.close()
      return navigate(url)
    }
    const tab = preopened === undefined ? openBlankTab() : preopened
    if (tab) tab.location.href = url
    else window.location.assign(url) // van bi chan popup -> chuyen trang
  }

  const go = () => {
    const tab = data.mode === 'shufti' ? openBlankTab() : null
    start.mutate(undefined, {
      onSuccess: ({ verification }) => {
        const url = verification.verification_url
        if (!url) {
          tab?.close()
          return toast.info('Verification is being prepared, please try again in a moment')
        }
        openUrl(url, tab)
      },
      onError: err => {
        tab?.close()
        if (apiErrorResponse(err)?.status !== 503) toast.error(apiErrorMessage(err, 'Could not start verification'))
      }
    })
  }

  if (v?.status === 'review') {
    return (
      <div className="border rounded-xl px-4 py-3 flex items-start gap-3 bg-amber-50 border-amber-200 text-amber-800">
        <ShieldAlert className="w-5 h-5 mt-0.5" />
        <div>
          <p className="font-medium">Identity check needs a manual review</p>
          <p className="text-sm mt-1">
            {data.mode === 'documents'
              ? 'We have your photos. An admin will compare them and you will get a notification.'
              : "We couldn't confirm your identity automatically. An admin will review your application."}
          </p>
        </div>
      </div>
    )
  }

  if (data.mode === 'documents') return <IdentityPhotosForm />

  const inProgress = v?.status === 'pending'
  return (
    <div className="border rounded-xl px-4 py-4 bg-indigo-50 border-indigo-200 text-indigo-900" data-testid="kyc-card">
      <div className="flex items-start gap-3">
        <ScanFace className="w-5 h-5 mt-0.5" />
        <div className="flex-1">
          <p className="font-medium">
            {inProgress ? 'Identity verification in progress' : 'Verify your identity to get approved instantly'}
          </p>
          <p className="text-sm mt-1">
            {inProgress
              ? 'Finish the photo steps. This page updates automatically when the result arrives.'
              : 'Take a photo of your ID card or passport and a quick selfie. If it matches, your shop goes live right away; otherwise an admin reviews it as usual.'}
          </p>
          {v?.status === 'expired' && !inProgress && (
            <p className="text-xs mt-1 text-indigo-700">Your previous session expired. Start a new one below.</p>
          )}
          {unavailable && (
            <p className="text-sm mt-2 text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              Identity verification is temporarily unavailable. Your application stays in review and an admin will check it.
            </p>
          )}
          <button
            type="button"
            onClick={() => (inProgress && v?.verification_url ? openUrl(v.verification_url) : go())}
            disabled={start.isPending}
            className="mt-3 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-60"
          >
            {start.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : unavailable ? <RotateCcw className="w-4 h-4" /> : <ScanFace className="w-4 h-4" />}
            {inProgress ? 'Continue verification' : unavailable ? 'Try again' : 'Verify identity'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default IdentityVerification
