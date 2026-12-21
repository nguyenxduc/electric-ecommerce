import { useState, useEffect } from 'react'
import { User, Mail, Phone, Home, Edit2, X } from 'lucide-react'
import { useValidateToken, useUpdateProfile } from '../../hooks/useAuth'
import { toast } from 'sonner'

type NameModalProps = {
  title: string
  onClose: () => void
  firstName: string
  lastName: string
  onFirstNameChange: (value: string) => void
  onLastNameChange: (value: string) => void
  onSubmit: () => void
  isLoading?: boolean
}

type FieldModalProps = {
  title: string
  onClose: () => void
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
  isLoading?: boolean
  type?: 'text' | 'email' | 'tel'
  placeholder?: string
  label?: string
}

function NameModal({
  title,
  onClose,
  firstName,
  lastName,
  onFirstNameChange,
  onLastNameChange,
  onSubmit,
  isLoading = false
}: NameModalProps) {
  return (
    <div
      className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl p-6 w-full max-w-md shadow-xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-xl font-semibold text-gray-900">{title}</h2>
          <button
            onClick={onClose}
            className="p-1 hover:bg-gray-100 rounded-full transition-colors"
          >
            <X className="w-5 h-5 text-gray-500" />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-xs text-blue-600 mb-2 ml-3">
              First Name
            </label>
            <input
              type="text"
              value={firstName}
              onChange={e => onFirstNameChange(e.target.value)}
              className="w-full px-4 py-3 border-2 border-blue-500 rounded-xl focus:outline-none focus:border-blue-600"
              placeholder="First name"
            />
          </div>

          <div>
            <label className="block text-xs text-blue-600 mb-2 ml-3">
              Last Name
            </label>
            <input
              type="text"
              value={lastName}
              onChange={e => onLastNameChange(e.target.value)}
              className="w-full px-4 py-3 border-2 border-blue-500 rounded-xl focus:outline-none focus:border-blue-600"
              placeholder="Last name"
            />
          </div>

          <button
            onClick={onSubmit}
            disabled={isLoading}
            className="btn-primary w-full py-3 mt-6"
          >
            {isLoading ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}

function FieldModal({
  title,
  onClose,
  value,
  onChange,
  onSubmit,
  isLoading = false,
  type = 'text',
  placeholder = '',
  label = ''
}: FieldModalProps) {
  return (
    <div
      className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl p-6 w-full max-w-md shadow-xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-xl font-semibold text-gray-900">{title}</h2>
          <button
            onClick={onClose}
            className="p-1 hover:bg-gray-100 rounded-full transition-colors"
          >
            <X className="w-5 h-5 text-gray-500" />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            {label && (
              <label className="block text-xs text-blue-600 mb-2 ml-3">
                {label}
              </label>
            )}
            <input
              type={type}
              value={value}
              onChange={e => onChange(e.target.value)}
              className="w-full px-4 py-3 border-2 border-blue-500 rounded-xl focus:outline-none focus:border-blue-600"
              placeholder={placeholder}
            />
          </div>

          <button
            onClick={onSubmit}
            disabled={isLoading}
            className="btn-primary w-full py-3 mt-6"
          >
            {isLoading ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default function Profile() {
  const { data: userData, isLoading } = useValidateToken()
  const updateProfile = useUpdateProfile()

  const [showNameModal, setShowNameModal] = useState(false)
  const [showPhoneModal, setShowPhoneModal] = useState(false)
  const [showAddressModal, setShowAddressModal] = useState(false)

  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [phoneEdit, setPhoneEdit] = useState('')
  const [address, setAddress] = useState('')
  const [addressEdit, setAddressEdit] = useState('')

  // Initialize from user data
  useEffect(() => {
    if (userData?.user) {
      const nameParts = (userData.user.name || '').split(' ')
      setFirstName(nameParts[0] || '')
      setLastName(nameParts.slice(1).join(' ') || '')
      setFullName(userData.user.name || '')
      setEmail(userData.user.email || '')
      setPhone(userData.user.phone || '')
      setPhoneEdit(userData.user.phone || '')
      setAddress(userData.user.address || '')
      setAddressEdit(userData.user.address || '')
    }
  }, [userData])

  const handleSaveName = async () => {
    const newFullName = `${firstName} ${lastName}`.trim()
    if (!newFullName) {
      toast.error('Name cannot be empty')
      return
    }

    try {
      await updateProfile.mutateAsync({ name: newFullName })
      setFullName(newFullName)
      setShowNameModal(false)
      toast.success('Name updated successfully')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to update name')
    }
  }

  const handleSavePhone = async () => {
    try {
      await updateProfile.mutateAsync({ phone: phoneEdit })
      setPhone(phoneEdit)
      setShowPhoneModal(false)
      toast.success('Phone number updated successfully')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to update phone number')
    }
  }

  const handleSaveAddress = async () => {
    try {
      await updateProfile.mutateAsync({ address: addressEdit })
      setAddress(addressEdit)
      setShowAddressModal(false)
      toast.success('Address updated successfully')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to update address')
    }
  }

  if (isLoading) {
    return <div className="p-8">Loading...</div>
  }

  if (!userData?.user) {
    return <div className="p-8">Please log in to view your profile</div>
  }

  return (
    <div className="bg-white rounded-3xl ring-1 ring-gray-200/70 p-6 sm:p-8">
      <div className="max-w-3xl">
        {/* Header */}
        <div className="mb-7">
          <h1 className="text-2xl sm:text-3xl font-bold text-ink">
            Personal data
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Manage your account information and contact details
          </p>
        </div>

        {/* Form Fields */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          {/* Full name */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">
              Full name
            </label>
            <div className="bg-paper/80 ring-1 ring-gray-200/80 rounded-2xl px-4 py-3.5 flex items-center justify-between gap-2 transition-colors hover:ring-gray-300">
              <div className="flex min-w-0 items-center gap-3">
                <User className="w-4 h-4 shrink-0 text-gray-400" />
                <span className="text-sm font-medium text-ink truncate">{fullName}</span>
              </div>
              <button
                type="button"
                onClick={() => setShowNameModal(true)}
                aria-label="Edit name"
                className="p-1.5 text-brand-700 hover:bg-white rounded-full transition-colors shrink-0"
              >
                <Edit2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Email (read-only) */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">
              E-mail Address
            </label>
            <div className="bg-paper/80 ring-1 ring-gray-200/80 rounded-2xl px-4 py-3.5 flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-3">
                <Mail className="w-4 h-4 shrink-0 text-gray-400" />
                <span className="text-sm font-medium text-gray-700 truncate">{email}</span>
              </div>
            </div>
          </div>

          {/* Phone number */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">
              Phone number
            </label>
            <div className="bg-paper/80 ring-1 ring-gray-200/80 rounded-2xl px-4 py-3.5 flex items-center justify-between gap-2 transition-colors hover:ring-gray-300">
              <div className="flex min-w-0 items-center gap-3">
                <Phone className="w-4 h-4 shrink-0 text-gray-400" />
                <span className="text-sm font-medium text-ink truncate">{phone || 'Not set'}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPhoneEdit(phone)
                  setShowPhoneModal(true)
                }}
                aria-label="Edit phone number"
                className="p-1.5 text-brand-700 hover:bg-white rounded-full transition-colors shrink-0"
              >
                <Edit2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Address */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">
              Address
            </label>
            <div className="bg-paper/80 ring-1 ring-gray-200/80 rounded-2xl px-4 py-3.5 flex items-center justify-between gap-2 transition-colors hover:ring-gray-300">
              <div className="flex min-w-0 items-center gap-3">
                <Home className="w-4 h-4 shrink-0 text-gray-400" />
                <span className="text-sm font-medium text-ink truncate">{address || 'Not set'}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAddressEdit(address)
                  setShowAddressModal(true)
                }}
                aria-label="Edit address"
                className="p-1.5 text-brand-700 hover:bg-white rounded-full transition-colors shrink-0"
              >
                <Edit2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Modals */}
      {showNameModal && (
        <NameModal
          title="Edit Full Name"
          onClose={() => setShowNameModal(false)}
          firstName={firstName}
          lastName={lastName}
          onFirstNameChange={setFirstName}
          onLastNameChange={setLastName}
          onSubmit={handleSaveName}
          isLoading={updateProfile.isPending}
        />
      )}

      {showPhoneModal && (
        <FieldModal
          title="Edit Phone Number"
          onClose={() => setShowPhoneModal(false)}
          value={phoneEdit}
          onChange={setPhoneEdit}
          onSubmit={handleSavePhone}
          isLoading={updateProfile.isPending}
          type="tel"
          placeholder="Enter phone number"
          label="Phone Number"
        />
      )}

      {showAddressModal && (
        <FieldModal
          title="Edit Address"
          onClose={() => setShowAddressModal(false)}
          value={addressEdit}
          onChange={setAddressEdit}
          onSubmit={handleSaveAddress}
          isLoading={updateProfile.isPending}
          type="text"
          placeholder="Enter address"
          label="Address"
        />
      )}
    </div>
  )
}
