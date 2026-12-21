import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { apiErrorMessage } from '../../../lib/apiError'
import { BadgeCheck, Clock, Ban, CircleSlash, Store } from 'lucide-react'
import { getMyShop, updateMyShop } from '../../../client/services/shopService'
import { updateShopSettings, uploadShopImages } from '../../services/sellerService'
import { usdToVnd, vndToUsd } from '../../../client/utils/formatMoney'
import AdminUnitPicker from '../../../client/components/address/AdminUnitPicker'
import { adminUnitErrors, EMPTY_ADMIN, type AdminValue } from '../../../client/components/address/adminUnit'

type Picked = { file: File; url: string } | null
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_IMAGE_BYTES = 2 * 1024 * 1024

const STATUS_INFO: Record<
  string,
  { icon: React.ComponentType<{ className?: string }>; label: string; className: string }
> = {
  pending: {
    icon: Clock,
    label: 'Pending review',
    className: 'bg-yellow-50 border-yellow-200 text-yellow-800'
  },
  active: {
    icon: BadgeCheck,
    label: 'Active',
    className: 'bg-green-50 border-green-200 text-green-800'
  },
  rejected: {
    icon: CircleSlash,
    label: 'Rejected',
    className: 'bg-red-50 border-red-200 text-red-800'
  },
  suspended: {
    icon: Ban,
    label: 'Suspended',
    className: 'bg-orange-50 border-orange-200 text-orange-800'
  }
}

export default function SellerShopProfile() {
  const qc = useQueryClient()
  const { data: shop, isLoading } = useQuery({
    queryKey: ['my-shop'],
    queryFn: getMyShop,
    retry: false
  })

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [contactEmail, setContactEmail] = useState('')
  const [contactPhone, setContactPhone] = useState('')
  const [address, setAddress] = useState('')
  const [shippingFee, setShippingFee] = useState('')
  const [freeShippingThreshold, setFreeShippingThreshold] = useState('')
  // Diem lay hang: tinh/phuong chon tu danh muc 2 cap (kem ma de GHN bao phi)
  const [pickup, setPickup] = useState<AdminValue>(EMPTY_ADMIN)
  const [pickupAddress, setPickupAddress] = useState('')
  // Chi khi seller tu chon tinh/phuong moi gui va bat buoc du ca hai; khong thi giu
  // nguyen diem lay hang dang luu (shop cu chua co / ten khong khop danh muc van
  // luu duoc mo ta, anh, phi ship... ma khong bi bat chon lai)
  const [pickupDirty, setPickupDirty] = useState(false)
  const [showPickupErrors, setShowPickupErrors] = useState(false)
  const pickupErrors = adminUnitErrors(pickup, { province: 'Required', ward: 'Required' })

  // Anh moi chon (chua luu): giu File + object URL de xem truoc
  const [logo, setLogo] = useState<Picked>(null)
  const [banner, setBanner] = useState<Picked>(null)
  useEffect(() => () => void (logo && URL.revokeObjectURL(logo.url)), [logo])
  useEffect(() => () => void (banner && URL.revokeObjectURL(banner.url)), [banner])
  const pickImage = (set: (p: Picked) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!IMAGE_TYPES.includes(file.type)) return void toast.error('Use a JPG, PNG or WebP image')
    if (file.size > MAX_IMAGE_BYTES) return void toast.error('Image must be 2MB or smaller')
    set({ file, url: URL.createObjectURL(file) })
  }

  useEffect(() => {
    if (shop) {
      setPickup({
        province_code: shop.pickup_province_code ?? null,
        province: shop.pickup_province || '',
        ward_code: shop.pickup_ward_code ?? null,
        ward: shop.pickup_ward || ''
      })
      setPickupAddress(shop.pickup_address || '')
      setPickupDirty(false)
      setShowPickupErrors(false)
      setName(shop.name || '')
      setDescription(shop.description || '')
      setContactEmail(shop.contact_email || '')
      setContactPhone(shop.contact_phone || '')
      setAddress(shop.address || '')
      setShippingFee(
        shop.shipping_fee_override != null
          ? String(usdToVnd(shop.shipping_fee_override))
          : ''
      )
      setFreeShippingThreshold(
        shop.free_shipping_threshold_override != null
          ? String(usdToVnd(shop.free_shipping_threshold_override))
          : ''
      )
    }
  }, [shop])

  const updateMut = useMutation({
    mutationFn: async () => {
      await updateShopSettings(
        pickupDirty
          ? {
              pickup_province: pickup.province,
              pickup_province_code: pickup.province_code ?? '',
              pickup_ward: pickup.ward,
              pickup_ward_code: pickup.ward_code ?? '',
              // Danh muc 2 cap khong con quan/huyen: bo quan cu
              pickup_district: '',
              pickup_address: pickupAddress
            }
          : // Khong gui khoa tinh/phuong -> server giu nguyen gia tri dang luu
            { pickup_address: pickupAddress }
      )
      const saved = await updateMyShop({
        name,
        description,
        contact_email: contactEmail,
        contact_phone: contactPhone,
        address,
        shipping_fee_override: shippingFee === '' ? '' : String(vndToUsd(shippingFee)),
        free_shipping_threshold_override:
          freeShippingThreshold === '' ? '' : String(vndToUsd(freeShippingThreshold))
      })
      if (logo || banner) {
        // Thong tin da luu; anh loi (vd. Cloudinary chua cau hinh) chi bao rieng
        try {
          await uploadShopImages({ logo: logo?.file, banner: banner?.file })
          setLogo(null)
          setBanner(null)
        } catch (err) {
          toast.error(apiErrorMessage(err, 'Image upload failed. Other changes were saved.'))
        }
      }
      return saved
    },
    onSuccess: () => {
      toast.success(
        shop?.status === 'rejected'
          ? 'Application resubmitted for review'
          : 'Shop profile updated'
      )
      qc.invalidateQueries({ queryKey: ['my-shop'] })
    },
    onError: (err: unknown) =>
      toast.error(apiErrorMessage(err, 'Failed to update shop'))
  })

  if (isLoading) {
    return <div className="h-64 bg-gray-200 rounded-lg animate-pulse" />
  }

  if (!shop) {
    return (
      <div className="bg-white rounded-lg border p-8 text-center space-y-3">
        <Store className="w-10 h-10 text-gray-400 mx-auto" />
        <p className="text-gray-600">
          You don't have a shop yet. Apply from your profile page.
        </p>
      </div>
    )
  }

  const statusInfo = STATUS_INFO[shop.status] || STATUS_INFO.pending
  const StatusIcon = statusInfo.icon

  return (
    <div className="space-y-4 max-w-2xl">
      <h1 className="text-xl font-semibold">Shop Profile</h1>

      <div
        className={`border rounded-lg px-4 py-3 flex items-start gap-3 ${statusInfo.className}`}
      >
        <StatusIcon className="w-5 h-5 mt-0.5" />
        <div>
          <p className="font-medium">Status: {statusInfo.label}</p>
          {shop.status === 'pending' && (
            <p className="text-sm mt-1">
              Your application is being reviewed by the marketplace team. Your
              products stay hidden from buyers until approval.
            </p>
          )}
          {shop.status === 'rejected' && (
            <p className="text-sm mt-1">
              {shop.rejection_reason
                ? `Reason: ${shop.rejection_reason}`
                : 'No reason provided.'}{' '}
              Update your details below and save to resubmit.
            </p>
          )}
          {shop.status === 'suspended' && (
            <p className="text-sm mt-1">
              {shop.rejection_reason
                ? `Reason: ${shop.rejection_reason}`
                : 'Your shop is suspended and hidden from buyers. Contact support.'}
            </p>
          )}
        </div>
      </div>

      <form
        className="bg-white rounded-lg border p-6 space-y-4"
        onSubmit={e => {
          e.preventDefault()
          if (!name.trim()) {
            toast.error('Shop name is required')
            return
          }
          if (pickupDirty && Object.keys(pickupErrors).length) {
            setShowPickupErrors(true)
            toast.error('Please select the pickup province / city and ward / commune')
            return
          }
          updateMut.mutate()
        }}
      >
        <div className="space-y-3">
          <div className="text-sm font-medium">Logo & banner</div>
          <div className="relative h-28 sm:h-36 rounded-lg border bg-gray-100 overflow-hidden">
            {banner?.url || shop.banner_url ? (
              <img
                src={banner?.url || shop.banner_url || ''}
                alt="Shop banner"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-gray-400">
                No banner
              </div>
            )}
            <label className="absolute right-2 bottom-2 cursor-pointer rounded bg-white/90 border px-2 py-1 text-xs hover:bg-white">
              {banner ? 'Change banner' : 'Upload banner'}
              <input
                type="file"
                accept={IMAGE_TYPES.join(',')}
                className="sr-only"
                aria-label="Banner image"
                onChange={pickImage(setBanner)}
              />
            </label>
          </div>
          <div className="flex items-center gap-3">
            <div className="w-16 h-16 rounded-full border bg-gray-100 overflow-hidden shrink-0">
              {logo?.url || shop.logo_url ? (
                <img
                  src={logo?.url || shop.logo_url || ''}
                  alt="Shop logo"
                  className="w-full h-full object-cover"
                />
              ) : (
                <Store className="w-6 h-6 m-5 text-gray-400" />
              )}
            </div>
            <label className="cursor-pointer rounded border px-3 py-1.5 text-sm hover:bg-gray-50">
              {logo ? 'Change logo' : 'Upload logo'}
              <input
                type="file"
                accept={IMAGE_TYPES.join(',')}
                className="sr-only"
                aria-label="Logo image"
                onChange={pickImage(setLogo)}
              />
            </label>
            {(logo || banner) && (
              <button
                type="button"
                className="text-xs text-gray-500 hover:underline"
                onClick={() => {
                  setLogo(null)
                  setBanner(null)
                }}
              >
                Discard new images
              </button>
            )}
          </div>
          <p className="text-xs text-gray-500">
            JPG, PNG or WebP, up to 2MB. New images upload when you save.
          </p>
        </div>
        <div className="border-t pt-4">
          <label className="block text-sm font-medium mb-1">Shop name</label>
          <input
            className="w-full border rounded-lg px-3 py-2"
            value={name}
            onChange={e => setName(e.target.value)}
          />
          <p className="text-xs text-gray-500 mt-1">
            Public URL: /shop/{shop.slug}
          </p>
        </div>
        <div>
          <label className="block text-sm font-medium mb-1">Description</label>
          <textarea
            className="w-full border rounded-lg px-3 py-2 min-h-[100px]"
            value={description}
            onChange={e => setDescription(e.target.value)}
          />
        </div>
        <div className="grid md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium mb-1">
              Contact email
            </label>
            <input
              type="email"
              className="w-full border rounded-lg px-3 py-2"
              value={contactEmail}
              onChange={e => setContactEmail(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">
              Contact phone
            </label>
            <input
              className="w-full border rounded-lg px-3 py-2"
              value={contactPhone}
              onChange={e => setContactPhone(e.target.value)}
            />
          </div>
        </div>
        <div>
          <label className="block text-sm font-medium mb-1">Address</label>
          <input
            className="w-full border rounded-lg px-3 py-2"
            value={address}
            onChange={e => setAddress(e.target.value)}
          />
        </div>
        <div className="grid md:grid-cols-2 gap-4 border-t pt-4">
          <div>
            <label className="block text-sm font-medium mb-1">
              Shipping fee (₫)
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              className="w-full border rounded-lg px-3 py-2"
              value={shippingFee}
              onChange={e => setShippingFee(e.target.value)}
              placeholder="Platform default"
            />
            <p className="text-xs text-gray-500 mt-1">
              Leave blank to use the platform default fee.
            </p>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">
              Free shipping from (₫)
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              className="w-full border rounded-lg px-3 py-2"
              value={freeShippingThreshold}
              onChange={e => setFreeShippingThreshold(e.target.value)}
              placeholder="Platform default"
            />
            <p className="text-xs text-gray-500 mt-1">
              Orders from your shop above this amount ship free.
            </p>
          </div>
        </div>
        <div className="border-t pt-4 space-y-3">
          <div className="font-medium">Pickup address</div>
          <div className="grid md:grid-cols-2 gap-4">
            <AdminUnitPicker
              idPrefix="shop-pickup"
              value={pickup}
              onChange={(v, source) => {
                setPickup(v)
                if (source === 'user') setPickupDirty(true)
              }}
              error={showPickupErrors && pickupDirty ? pickupErrors : undefined}
              inputClassName={err => `w-full border rounded-lg px-3 py-2 ${err ? 'border-red-400' : ''}`}
              renderField={({ label, id, error, children }) => (
                <div>
                  <label htmlFor={id} className="block text-sm font-medium mb-1">
                    {label}
                  </label>
                  {children}
                  {error && <p className="text-xs text-red-600 mt-1">{error}</p>}
                </div>
              )}
            />
          </div>
          <input
            className="w-full border rounded-lg px-3 py-2"
            placeholder="Street address"
            value={pickupAddress}
            onChange={e => setPickupAddress(e.target.value)}
          />
        </div>
        <div className="border-t pt-4 space-y-3">
          <div className="font-medium">Tax</div>
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium mb-1">Tax code</label>
              <input
                className="w-full border rounded-lg px-3 py-2 bg-gray-50"
                disabled
                value={shop.tax_code || ''}
                placeholder="Not set"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">
                Entity type
              </label>
              <input
                className="w-full border rounded-lg px-3 py-2 bg-gray-50"
                disabled
                value={
                  shop.tax_entity_type === 'company'
                    ? 'Company'
                    : 'Household / individual'
                }
              />
            </div>
          </div>
          <p className="text-xs text-gray-500">
            Tax information is read-only. Contact admin to change it.
          </p>
          <p className="text-xs text-gray-500">
            Household sellers have 1% VAT + 0.5% PIT withheld by the platform
            per Decree 117/2025.
          </p>
        </div>
        <button
          type="submit"
          disabled={updateMut.isPending}
          className="px-5 py-2.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-60"
        >
          {updateMut.isPending
            ? 'Saving...'
            : shop.status === 'rejected'
              ? 'Save & Resubmit'
              : 'Save changes'}
        </button>
      </form>
    </div>
  )
}
