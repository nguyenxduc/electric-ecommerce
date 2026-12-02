import React, { useState, useRef, useEffect } from 'react'
import { apiErrorResponse } from '../../lib/apiError'
import {
  Camera,
  Heart,
  Loader2,
  LogOut,
  MapPin,
  Package,
  ShieldCheck,
  Star,
  Store,
  Ticket,
  User as UserIcon,
  Users,
  X
} from 'lucide-react'
import { useNavigate, useLocation } from 'react-router-dom'
import { toast } from 'sonner'
import ConfirmModal from '../components/common/ConfirmModal'
import { openLoginModal } from '../utils/loginModal'

import Order from '../components/profile/Order'
import Wishlist from '../components/profile/Wishlist'
import Security from '../components/profile/Security'
import ProfileContent from '../components/profile/Profile'
import Loyalty from '../components/profile/Loyalty'
import VoucherWarehouse from '../components/profile/VoucherWarehouse'
import SellerTab from '../components/profile/SellerTab'
import FollowedShops from '../components/profile/FollowedShops'
import AddressBook from '../components/profile/AddressBook'
import {
  useValidateToken,
  useLogout,
  useUploadAvatar,
  useDeleteAvatar
} from '../hooks/useAuth'

export type ProfileTabKey =
  | 'profile'
  | 'orders'
  | 'wishlist'
  | 'following'
  | 'addresses'
  | 'security'
  | 'loyalty'
  | 'vouchers'
  | 'seller'

type NavItem = {
  key: ProfileTabKey
  label: string
  Icon: React.ComponentType<{ className?: string }>
}

const NAV: NavItem[] = [
  { key: 'profile', label: 'Personal Data', Icon: UserIcon },
  { key: 'orders', label: 'Orders', Icon: Package },
  { key: 'wishlist', label: 'Wish list', Icon: Heart },
  { key: 'following', label: 'Followed shops', Icon: Users },
  { key: 'addresses', label: 'Addresses', Icon: MapPin },
  { key: 'security', label: 'Security & access', Icon: ShieldCheck },
  { key: 'loyalty', label: 'Loyalty & Rewards', Icon: Star },
  { key: 'vouchers', label: 'Voucher warehouse', Icon: Ticket },
  { key: 'seller', label: 'Sell on Marketplace', Icon: Store }
]

const getInitials = (name?: string) =>
  (name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(w => w[0]?.toUpperCase())
    .join('')

function Profile() {
  // ?tab=seller cho phep link thang toi mot tab (vd. "Sell on ..." o trang chu)
  const [tabActive, setTabActive] = React.useState<ProfileTabKey>(() => {
    const t = new URLSearchParams(window.location.search).get('tab')
    return NAV.some(n => n.key === t) ? (t as ProfileTabKey) : 'profile'
  })
  // Profile van mounted khi bam link thong bao (vd. ?tab=orders&order=1): dong bo lai tab
  const { search } = useLocation()
  useEffect(() => {
    const t = new URLSearchParams(search).get('tab')
    if (NAV.some(n => n.key === t)) setTabActive(t as ProfileTabKey)
  }, [search])

  const fileInputRef = useRef<HTMLInputElement>(null)
  const [errorModal, setErrorModal] = useState<{
    title: string
    description: string
  } | null>(null)
  const [deleteConfirmModal, setDeleteConfirmModal] = useState(false)
  const [logoutModalOpen, setLogoutModalOpen] = useState(false)
  const navigate = useNavigate()

  const { data: userData, isLoading: userLoading } = useValidateToken()
  const logoutMutation = useLogout()
  const uploadAvatarMutation = useUploadAvatar()
  const deleteAvatarMutation = useDeleteAvatar()

  const handleLogout = async () => {
    try {
      await logoutMutation.mutateAsync()
      setLogoutModalOpen(false)
      toast.success('Logged out successfully')
      navigate('/')
    } catch (error: unknown) {
      toast.error(
        error instanceof Error && error.message
          ? error.message
          : 'Failed to logout'
      )
    }
  }

  const handleAvatarClick = () => {
    fileInputRef.current?.click()
  }

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp']
    if (!allowedTypes.includes(file.type)) {
      setErrorModal({
        title: 'Invalid file',
        description: 'Please select a JPEG, PNG, or WebP image file.'
      })
      return
    }

    if (file.size > 5 * 1024 * 1024) {
      setErrorModal({
        title: 'Image too large',
        description: 'Image size should be less than 5MB.'
      })
      return
    }

    try {
      await uploadAvatarMutation.mutateAsync(file)
      toast.success('Avatar uploaded successfully')
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
    } catch (error: unknown) {
      toast.error(
        (apiErrorResponse(error).data?.error as string) ||
          'Failed to upload avatar'
      )
    }
  }

  const handleDeleteAvatar = async () => {
    try {
      await deleteAvatarMutation.mutateAsync()
      toast.success('Avatar deleted successfully')
      setDeleteConfirmModal(false)
    } catch (error: unknown) {
      toast.error(
        (apiErrorResponse(error).data?.error as string) ||
          'Failed to delete avatar'
      )
    }
  }

  const avatarUrl = userData?.user?.avatar || ''
  const hasAvatar = !!avatarUrl
  const userName = userData?.user?.name || 'Guest'
  const userEmail = userData?.user?.email || ''

  // Khach chua dang nhap (hoac token het han): khong render cac tab, tranh goi API can xac thuc
  if (!userData) {
    if (userLoading) return <div className="min-h-screen bg-paper" />
    return (
      <div className="min-h-[65vh] bg-paper flex items-center justify-center px-4 py-12">
        <div className="bg-white rounded-3xl ring-1 ring-gray-200/80 p-8 sm:p-10 max-w-md w-full text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-paper text-ink">
            <UserIcon className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-xl font-bold text-ink">
            Please log in to view your account
          </h1>
          <p className="mt-2 text-sm text-gray-600">
            Sign in to see your orders, wishlist, vouchers and rewards.
          </p>
          <button
            type="button"
            onClick={openLoginModal}
            className="btn-primary mt-6"
          >
            Log in
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-paper py-8 sm:py-10">
      <ConfirmModal
        open={!!errorModal}
        title={errorModal?.title || ''}
        description={errorModal?.description}
        confirmText="Close"
        cancelText="Cancel"
        onConfirm={() => setErrorModal(null)}
        onClose={() => setErrorModal(null)}
      />
      <ConfirmModal
        open={deleteConfirmModal}
        title="Delete Avatar"
        description="Are you sure you want to delete your avatar? This action cannot be undone."
        confirmText="Delete"
        cancelText="Cancel"
        tone="danger"
        onConfirm={handleDeleteAvatar}
        onClose={() => setDeleteConfirmModal(false)}
      />
      <ConfirmModal
        open={logoutModalOpen}
        title="Log out?"
        description="Are you sure you want to log out? You will need to sign in again to access your account."
        confirmText={logoutMutation.isPending ? 'Logging out...' : 'Log out'}
        cancelText="Cancel"
        tone="danger"
        onConfirm={handleLogout}
        onClose={() => setLogoutModalOpen(false)}
      />

      <div className="section-wrap grid grid-cols-1 lg:grid-cols-[270px_1fr] gap-5 lg:gap-8 items-start">
        {/* Left Nav */}
        <aside className="min-w-0 bg-white rounded-3xl ring-1 ring-gray-200/70 p-3 sm:p-4 lg:sticky lg:top-24">
          <div className="flex items-center gap-3.5 px-2 pb-4 border-b border-gray-100">
            <div className="relative group shrink-0">
              {hasAvatar ? (
                <img
                  src={avatarUrl}
                  alt={userName}
                  className="border border-gray-200 rounded-full object-cover w-14 h-14"
                />
              ) : (
                <div className="w-14 h-14 rounded-full bg-brand-700 text-white text-base font-bold flex items-center justify-center">
                  {getInitials(userName)}
                </div>
              )}
              <div className="absolute inset-0 bg-ink/0 group-hover:bg-ink/50 rounded-full flex items-center justify-center gap-1.5 transition-colors">
                <button
                  type="button"
                  onClick={handleAvatarClick}
                  disabled={uploadAvatarMutation.isPending}
                  className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1.5 bg-white rounded-full shadow-sm hover:bg-paper transition disabled:opacity-50"
                  title="Upload avatar"
                  aria-label="Upload avatar"
                >
                  {uploadAvatarMutation.isPending ? (
                    <Loader2 className="w-3.5 h-3.5 text-ink animate-spin" />
                  ) : (
                    <Camera className="w-3.5 h-3.5 text-ink" />
                  )}
                </button>
                {hasAvatar && (
                  <button
                    type="button"
                    onClick={() => setDeleteConfirmModal(true)}
                    disabled={deleteAvatarMutation.isPending}
                    className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1.5 bg-white rounded-full shadow-sm hover:bg-red-50 transition disabled:opacity-50"
                    title="Delete avatar"
                    aria-label="Delete avatar"
                  >
                    {deleteAvatarMutation.isPending ? (
                      <Loader2 className="w-3.5 h-3.5 text-red-600 animate-spin" />
                    ) : (
                      <X className="w-3.5 h-3.5 text-red-600" />
                    )}
                  </button>
                )}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/jpg,image/png,image/webp"
                onChange={handleAvatarChange}
                className="hidden"
              />
            </div>
            <div className="min-w-0">
              <div className="font-semibold text-ink truncate">{userName}</div>
              {userEmail && (
                <div className="text-xs text-gray-500 truncate">
                  {userEmail}
                </div>
              )}
            </div>
          </div>

          {/* Duoi lg: thanh tab cuon ngang; tren desktop: danh sach doc dong bo Lucide icons */}
          <nav
            aria-label="Account sections"
            className="mt-3 flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0"
          >
            {NAV.map(({ key, label, Icon }) => {
              const active = key === tabActive
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTabActive(key)}
                  aria-current={active ? 'page' : undefined}
                  className={`shrink-0 lg:w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left whitespace-nowrap rounded-xl text-sm transition-colors ${
                    active
                      ? 'bg-ink text-white font-semibold shadow-sm'
                      : 'text-gray-600 font-medium hover:bg-paper hover:text-ink'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-white' : 'text-gray-400'
                    }`}
                  />
                  <span>{label}</span>
                </button>
              )
            })}

            <div className="hidden lg:block my-2 border-t border-gray-100" />

            <button
              type="button"
              onClick={() => setLogoutModalOpen(true)}
              className="shrink-0 lg:w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left whitespace-nowrap rounded-xl text-sm font-medium text-red-600 hover:bg-red-50 transition-colors"
            >
              <LogOut className="h-4 w-4 shrink-0" />
              <span>Log out</span>
            </button>
          </nav>
        </aside>

        {/* Main content */}
        <main className="min-w-0 min-h-[60vh]">
          {tabActive === 'profile' && <ProfileContent />}
          {tabActive === 'orders' && <Order />}
          {tabActive === 'wishlist' && <Wishlist />}
          {tabActive === 'following' && <FollowedShops />}
          {tabActive === 'addresses' && <AddressBook />}
          {tabActive === 'security' && <Security />}
          {tabActive === 'loyalty' && <Loyalty />}
          {tabActive === 'vouchers' && <VoucherWarehouse />}
          {tabActive === 'seller' && <SellerTab />}
        </main>
      </div>
    </div>
  )
}

export default Profile
