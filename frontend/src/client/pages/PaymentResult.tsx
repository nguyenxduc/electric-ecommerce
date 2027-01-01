import { useMemo } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { CheckCircle, XCircle, RotateCcw, Loader2 } from 'lucide-react'
import { formatPrice } from '../utils/formatMoney'
import { useVnpayReturn } from '../hooks/usePayment'

const USD_TO_VND = Number(import.meta.env.VITE_USD_TO_VND_RATE || 25000)

const PaymentResult = () => {
  const location = useLocation()
  const navigate = useNavigate()

  const params = useMemo(() => new URLSearchParams(location.search), [location.search])
  const responseCode = params.get('vnp_ResponseCode')
  const txnRef = params.get('vnp_TxnRef')
  const vnpAmount = params.get('vnp_Amount')
  const method = params.get('method') // cod | momo | bank_transfer | vnpay (default)
  const order = params.get('order')
  // One checkout may split into multiple shop-orders (comma-separated numbers)
  const orderNumbers = (params.get('orders') || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
  const amountParam = params.get('amount')
  const subtotalParam = params.get('subtotal')
  const tierDiscountParam = params.get('tierDiscount')
  const shopVoucherParam = params.get('shopVoucher')
  const platformVoucherParam = params.get('platformVoucher')
  const shippingParam = params.get('shipping')

  const momoResultCode = params.get('resultCode') ?? params.get('errorCode')
  const momoTransId = params.get('transId') ?? params.get('transID')
  const momoMessage = params.get('message') ?? params.get('errMsg')

  // VNPay quay ve kem vnp_*: server kiem chu ky, ghi ket qua va tra trang thai that.
  // Khong tin vnp_ResponseCode tren URL (ai cung sua duoc).
  const isVnpay = !!txnRef && method !== 'cod' && method !== 'momo' && method !== 'bank_transfer'
  const vnpay = useVnpayReturn(location.search, isVnpay)
  const vnpayPending = isVnpay && vnpay.isLoading

  const momoPending = method === 'momo' && (momoResultCode == null || momoResultCode === '')
  const pending = momoPending || vnpayPending
  const momoIsSuccess =
    method === 'momo' && momoResultCode != null
      ? String(momoResultCode) === '0' || String(momoResultCode) === '00'
      : false

  const isSuccess =
    method === 'cod' || method === 'bank_transfer'
      ? true
      : method === 'momo'
        ? momoIsSuccess
        : isVnpay
          ? vnpay.data?.status === 'paid'
          : false

  const amountDisplay = amountParam
    ? formatPrice(amountParam)
    : vnpay.data
      ? formatPrice(vnpay.data.amount)
      : vnpAmount
      ? formatPrice(Number(vnpAmount) / 100 / USD_TO_VND)
      : '-'

  const formatMoney = (value: string | null) =>
    value != null ? formatPrice(value) : '-'

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center px-4">
      <div className="bg-white shadow-xl rounded-2xl p-8 max-w-lg w-full text-center space-y-4">
        <div
          className={`mx-auto w-16 h-16 rounded-full flex items-center justify-center ${
            pending
              ? 'bg-blue-100 text-blue-600'
              : isSuccess
                ? 'bg-green-100 text-green-600'
                : 'bg-red-100 text-red-600'
          }`}
        >
          {pending ? (
            <Loader2 className="w-10 h-10 animate-spin" />
          ) : isSuccess ? (
            <CheckCircle className="w-10 h-10" />
          ) : (
            <XCircle className="w-10 h-10" />
          )}
        </div>
        <h1 className="text-2xl font-semibold">
          {pending
            ? vnpayPending
              ? 'Confirming VNPay payment...'
              : 'Processing MoMo payment...'
            : isSuccess
              ? method === 'cod' || method === 'bank_transfer'
                ? 'Order placed'
                : 'Payment successful'
              : 'Payment failed'}
        </h1>
        <p className="text-gray-600">
          {pending
            ? `We are confirming your payment with ${vnpayPending ? 'VNPay' : 'MoMo'}. Please wait a moment...`
            : isSuccess
              ? method === 'cod'
                ? 'Your order will be paid when it is delivered (COD).'
                : method === 'bank_transfer'
                  ? 'Your order has been created. Please complete the bank transfer.'
                  : method === 'momo'
                    ? 'Your order has been created and paid successfully through MoMo.'
                    : 'Thank you for your VNPay payment.'
              : isVnpay && vnpay.isError
                ? 'We could not verify this VNPay payment. Check your orders before paying again.'
                : 'The payment failed. Please try again or choose another payment method.'}
        </p>

        <div className="bg-gray-50 rounded-xl p-4 text-left text-sm text-gray-700 space-y-2">
          <div className="flex justify-between">
            <span>Transaction ID</span>
            <span className="font-semibold">{order || vnpay.data?.group_number || txnRef || '-'}</span>
          </div>
          {orderNumbers.length > 1 && (
            <div>
              <span>
                Your purchase was split into {orderNumbers.length} orders (one
                per shop):
              </span>
              <ul className="mt-1 space-y-0.5">
                {orderNumbers.map(num => (
                  <li key={num} className="font-semibold text-xs">
                    #{num}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex justify-between">
            <span>Amount</span>
            <span className="font-semibold">{amountDisplay}</span>
          </div>
          {subtotalParam && (
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span className="font-semibold">{formatMoney(subtotalParam)}</span>
            </div>
          )}
          {tierDiscountParam && Number(tierDiscountParam) > 0 && (
            <div className="flex justify-between text-green-700">
              <span>Tier discount</span>
              <span className="font-semibold">-{formatMoney(tierDiscountParam)}</span>
            </div>
          )}
          {[
            ['Shop vouchers', shopVoucherParam],
            ['Platform voucher', platformVoucherParam]
          ].map(
            ([label, amount]) =>
              Number(amount) > 0 && (
                <div key={label} className="flex justify-between text-green-700">
                  <span>{label}</span>
                  <span className="font-semibold">-{formatMoney(amount!)}</span>
                </div>
              )
          )}
          {shippingParam && (
            <div className="flex justify-between">
              <span>Shipping fee</span>
              <span className="font-semibold">
                {Number(shippingParam) > 0 ? formatMoney(shippingParam) : 'Free'}
              </span>
            </div>
          )}
          {method === 'momo' && (
            <>
              <div className="flex justify-between">
                <span>Response code</span>
                <span className="font-semibold">{momoResultCode ?? '-'}</span>
              </div>
              {momoTransId && (
                <div className="flex justify-between">
                  <span>transId</span>
                  <span className="font-semibold">{momoTransId}</span>
                </div>
              )}
              {momoMessage && (
                <div className="text-gray-600 break-words">
                  {momoMessage}
                </div>
              )}
            </>
          )}
          {method !== 'cod' && method !== 'bank_transfer' && method !== 'momo' && (
            <div className="flex justify-between">
              <span>Response code</span>
              <span className="font-semibold">{responseCode || '-'}</span>
            </div>
          )}
        </div>

        {isSuccess && !pending && (
          <div className="text-left text-sm text-gray-600 border border-blue-100 bg-blue-50 rounded-xl p-4">
            <p className="font-medium text-gray-900 mb-1">What happens next</p>
            <ul className="list-disc pl-5 space-y-0.5">
              <li>The shop confirms and packs your order.</li>
              <li>You get a notification when it ships, with live tracking.</li>
              <li>
                {method === 'cod'
                  ? 'Pay the courier in cash when the parcel arrives.'
                  : 'Track progress any time under Profile > Orders.'}
              </li>
            </ul>
          </div>
        )}

        <div className="flex flex-wrap justify-center gap-3 pt-2">
          {isSuccess && !pending && (
            <button
              onClick={() => navigate('/profile?tab=orders')}
              className="px-5 py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
            >
              View order
            </button>
          )}
          <button
            onClick={() => navigate('/collection/all')}
            className={
              isSuccess && !pending
                ? 'px-5 py-3 border border-gray-200 rounded-lg text-gray-700 hover:bg-gray-50'
                : 'px-5 py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700'
            }
          >
            Continue shopping
          </button>
          {pending ? (
            <button
              onClick={() => navigate('/profile?tab=orders')}
              className="px-5 py-3 border border-gray-200 rounded-lg text-gray-700 hover:bg-gray-50 flex items-center gap-2"
            >
              Check order
            </button>
          ) : !isSuccess ? (
            <button
              onClick={() => navigate('/checkout')}
              className="px-5 py-3 border border-gray-200 rounded-lg text-gray-700 hover:bg-gray-50 flex items-center gap-2"
            >
              <RotateCcw className="w-4 h-4" />
              Try again
            </button>
          ) : null}
        </div>
      </div>
    </div>
  )
}

export default PaymentResult

