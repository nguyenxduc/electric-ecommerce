import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { BadgeCheck, Ban, CircleSlash, FileText, Receipt, Store, X } from 'lucide-react'
import adminShopService, { AdminShop } from '../../services/shopService'
import SkeletonTable from '../../components/common/SkeletonTable'
import AdminPagination from '../../components/common/AdminPagination'
import ConfirmModal from '../../../client/components/common/ConfirmModal'
import { useListQueryParams } from '../../hooks/useListQueryParams'
import { fmtDate } from '../../utils/date'
import { apiErrorMessage } from '../../../lib/apiError'

const STATUS_TABS = [
  { key: '', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'active', label: 'Active' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'suspended', label: 'Suspended' },
  // Don cho ma xac minh danh tinh khong tu ket luan duoc
  { key: 'kyc-review', label: 'Needs review' }
] as const

const IDENTITY: Record<string, { label: string; cls: string }> = {
  accepted: { label: 'Verified', cls: 'bg-green-100 text-green-700' },
  declined: { label: 'Failed', cls: 'bg-red-100 text-red-700' },
  review: { label: 'Needs review', cls: 'bg-amber-100 text-amber-800' },
  pending: { label: 'Pending', cls: 'bg-blue-50 text-blue-700' },
  expired: { label: 'Expired', cls: 'bg-gray-100 text-gray-600' }
}

const IdentityBadge = ({ shop }: { shop: AdminShop }) => {
  const v = shop.verification
  if (!v) return <span className="text-gray-400">—</span>
  const meta = IDENTITY[v.status] ?? IDENTITY.expired
  return (
    <span
      className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${meta.cls}`}
      title={v.decision_reason ?? undefined}
    >
      {meta.label}
      {v.status === 'declined' && v.decision_reason ? `: ${v.decision_reason}` : ''}
    </span>
  )
}

const STATUS_BADGE: Record<string, string> = {
  pending: 'bg-yellow-100 text-yellow-800',
  active: 'bg-green-100 text-green-700',
  rejected: 'bg-red-100 text-red-700',
  suspended: 'bg-gray-200 text-gray-700'
}

// Ly do tu choi hay gap, admin bam de dien nhanh
const REJECT_TEMPLATES = [
  'Missing or invalid tax information',
  'Pickup address incomplete',
  'Shop name violates policy'
]

type ReasonAction = { type: 'reject' | 'suspend'; shop: AdminShop } | null

export default function AdminShopsList() {
  const [limit] = useState(10)
  const { page, q: query, setPage, setQ: setQuery, searchParams, setSearchParams } = useListQueryParams()
  // Tab trang thai song o URL (?status=); doi tab = ve trang 1 trong CUNG mot lan cap nhat
  const statusTab = searchParams.get('status') || ''
  const setStatusTab = (v: string) => {
    const next = new URLSearchParams(searchParams)
    if (v) next.set('status', v)
    else next.delete('status')
    next.set('page', '1')
    setSearchParams(next)
  }
  const [approveShopTarget, setApproveShopTarget] = useState<AdminShop | null>(
    null
  )
  const [reasonAction, setReasonAction] = useState<ReasonAction>(null)
  const [reason, setReason] = useState('')
  const [taxShop, setTaxShop] = useState<AdminShop | null>(null)
  const [taxCode, setTaxCode] = useState('')
  const [taxType, setTaxType] = useState('household')
  const [reviewShop, setReviewShop] = useState<AdminShop | null>(null)

  const qc = useQueryClient()
  const { data, isLoading } = useQuery({
    queryKey: ['admin-shops', page, limit, statusTab, query],
    queryFn: () =>
      adminShopService.list({
        page,
        limit,
        status: statusTab && statusTab !== 'kyc-review' ? statusTab : undefined,
        kyc: statusTab === 'kyc-review' ? 'review' : undefined,
        search: query || undefined
      })
  })

  const invalidate = () => qc.invalidateQueries({ queryKey: ['admin-shops'] })

  const approveMut = useMutation({
    mutationFn: (id: number) => adminShopService.approve(id),
    onSuccess: () => {
      toast.success('Shop approved')
      invalidate()
    },
    onError: err =>
      toast.error(apiErrorMessage(err, 'Failed to approve shop'))
  })

  const rejectMut = useMutation({
    mutationFn: ({ id, reason }: { id: number; reason?: string }) =>
      adminShopService.reject(id, reason),
    onSuccess: () => {
      toast.success('Shop rejected')
      invalidate()
    },
    onError: err =>
      toast.error(apiErrorMessage(err, 'Failed to reject shop'))
  })

  const suspendMut = useMutation({
    mutationFn: ({ id, reason }: { id: number; reason?: string }) =>
      adminShopService.suspend(id, reason),
    onSuccess: () => {
      toast.success('Shop suspended')
      invalidate()
    },
    onError: err =>
      toast.error(apiErrorMessage(err, 'Failed to suspend shop'))
  })

  const taxMut = useMutation({
    mutationFn: () =>
      adminShopService.updateTax(taxShop!.id, {
        tax_code: taxCode.trim(),
        tax_entity_type: taxType
      }),
    onSuccess: () => {
      toast.success('Tax info updated')
      setTaxShop(null)
      invalidate()
    },
    onError: err =>
      toast.error(apiErrorMessage(err, 'Failed to update tax info'))
  })

  const shops = data?.data?.data?.shops || []
  const pagination = data?.data?.data?.pagination
  const statusCounts = data?.data?.data?.status_counts || {}
  const pages = useMemo(
    () => Math.max(1, pagination?.total_pages || 1),
    [pagination]
  )

  const submitReason = () => {
    if (!reasonAction) return
    const payload = { id: reasonAction.shop.id, reason: reason || undefined }
    if (reasonAction.type === 'reject') rejectMut.mutate(payload)
    else suspendMut.mutate(payload)
    setReasonAction(null)
    setReason('')
  }

  const renderActions = (shop: AdminShop) => (
      <div className="flex flex-wrap items-center gap-3">
        <button
          title="Review application"
          className="text-gray-700 flex items-center gap-1"
          onClick={() => setReviewShop(shop)}
        >
          <FileText className="w-4 h-4" /> Review
        </button>
        {shop.status !== 'active' && (
          <button
            title="Approve"
            className="text-green-600 flex items-center gap-1"
            onClick={() => setApproveShopTarget(shop)}
          >
            <BadgeCheck className="w-4 h-4" /> Approve
          </button>
        )}
        {shop.status === 'pending' && (
          <button
            title="Reject"
            className="text-red-600 flex items-center gap-1"
            onClick={() =>
              setReasonAction({ type: 'reject', shop })
            }
          >
            <CircleSlash className="w-4 h-4" /> Reject
          </button>
        )}
        <button
          title="Tax info"
          className="text-blue-600 flex items-center gap-1"
          onClick={() => {
            setTaxShop(shop)
            setTaxCode(shop.tax_code || '')
            setTaxType(shop.tax_entity_type || 'household')
          }}
        >
          <Receipt className="w-4 h-4" /> Tax
        </button>
        {shop.status === 'active' && (
          <button
            title="Suspend"
            className="text-orange-600 flex items-center gap-1"
            onClick={() =>
              setReasonAction({ type: 'suspend', shop })
            }
          >
            <Ban className="w-4 h-4" /> Suspend
          </button>
        )}
      </div>
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold flex items-center gap-2">
          <Store className="w-5 h-5" /> Shops
        </h1>
        <input
          className="border rounded px-3 py-2 text-sm w-full sm:w-64 min-w-0"
          placeholder="Search by name, slug or owner email"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
      </div>

      <div className="flex gap-2 border-b overflow-x-auto whitespace-nowrap">
        {STATUS_TABS.map(tab => (
          <button
            key={tab.key}
            onClick={() => {
              setStatusTab(tab.key)
            }}
            className={`px-4 py-2 text-sm border-b-2 -mb-px transition ${
              statusTab === tab.key
                ? 'border-green-600 text-green-700 font-medium'
                : 'border-transparent text-gray-600 hover:text-gray-900'
            }`}
          >
            {tab.label}
            {tab.key && statusCounts[tab.key] ? (
              <span className="ml-1 text-xs text-gray-500">
                ({statusCounts[tab.key]})
              </span>
            ) : null}
          </button>
        ))}
      </div>

      <div className="bg-white rounded border">
        {isLoading ? (
          <SkeletonTable rows={5} cols={8} />
        ) : (
          <>
            {/* Mobile: moi shop la 1 the, hanh dong luon hien */}
            <div className="md:hidden divide-y">
              {shops.length === 0 && (
                <div className="p-6 text-center text-gray-500">No shops found</div>
              )}
              {shops.map(shop => (
                <div key={shop.id} className="p-3 space-y-2 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium break-words">{shop.name}</div>
                      <div className="text-xs text-gray-500 break-all">{shop.owner?.email}</div>
                    </div>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-full text-xs font-medium ${
                        STATUS_BADGE[shop.status] || 'bg-gray-100'
                      }`}
                    >
                      {shop.status}
                    </span>
                  </div>
                  {shop.verification && (
                    <div className="text-xs">
                      Identity: <IdentityBadge shop={shop} />
                    </div>
                  )}
                  <div className="text-xs text-gray-500">
                    {shop._count?.products ?? 0} products · {shop._count?.orders ?? 0} orders · {fmtDate(shop.created_at)}
                  </div>
                  {shop.rejection_reason && (
                    <div className="text-xs text-red-600">Reason: {shop.rejection_reason}</div>
                  )}
                  {renderActions(shop)}
                </div>
              ))}
            </div>
            <div className="hidden md:block overflow-x-auto"><table className="w-full text-sm">
              <thead className="bg-green-50">
                <tr>
                  <th className="text-left p-2">Shop</th>
                  <th className="text-left p-2">Owner</th>
                  <th className="text-left p-2">Status</th>
                  <th className="text-left p-2">Identity</th>
                  <th className="text-left p-2">Products</th>
                  <th className="text-left p-2">Orders</th>
                  <th className="text-left p-2">Applied</th>
                  <th className="text-left p-2">Actions</th>
                </tr>
              </thead>
              <tbody>
                {shops.length === 0 && (
                  <tr>
                    <td colSpan={8} className="p-6 text-center text-gray-500">
                      No shops found
                    </td>
                  </tr>
                )}
                {shops.map(shop => (
                  <tr key={shop.id} className="border-t align-top">
                    <td className="p-2">
                      <div className="flex items-center gap-2">
                        {shop.logo_url ? (
                          <img
                            src={shop.logo_url}
                            className="h-8 w-8 rounded object-cover"
                          />
                        ) : (
                          <div className="h-8 w-8 rounded bg-gray-100 flex items-center justify-center">
                            <Store className="w-4 h-4 text-gray-400" />
                          </div>
                        )}
                        <div>
                          <div className="font-medium">{shop.name}</div>
                          <div className="text-xs text-gray-500">
                            /{shop.slug}
                          </div>
                        </div>
                      </div>
                      {shop.rejection_reason && (
                        <div className="text-xs text-red-600 mt-1">
                          Reason: {shop.rejection_reason}
                        </div>
                      )}
                    </td>
                    <td className="p-2">
                      <div>{shop.owner?.name || '—'}</div>
                      <div className="text-xs text-gray-500">
                        {shop.owner?.email}
                      </div>
                    </td>
                    <td className="p-2">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${
                          STATUS_BADGE[shop.status] || 'bg-gray-100'
                        }`}
                      >
                        {shop.status}
                      </span>
                    </td>
                    <td className="p-2">
                      <IdentityBadge shop={shop} />
                    </td>
                    <td className="p-2">{shop._count?.products ?? 0}</td>
                    <td className="p-2">{shop._count?.orders ?? 0}</td>
                    <td className="p-2">
                      {fmtDate(shop.created_at)}
                    </td>
                    <td className="p-2">
                      {renderActions(shop)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
            <AdminPagination
              page={pagination?.current_page || page}
              totalPages={pages}
              onPageChange={setPage}
              totalItems={pagination?.total_count}
            />
          </>
        )}
      </div>

      <ConfirmModal
        open={approveShopTarget !== null}
        title={`Approve "${approveShopTarget?.name}"?`}
        description="The shop becomes visible to buyers and its owner gains seller access."
        confirmText="Approve"
        cancelText="Cancel"
        confirmClassName="bg-green-600 hover:bg-green-700"
        onClose={() => setApproveShopTarget(null)}
        onConfirm={() => {
          if (approveShopTarget) approveMut.mutate(approveShopTarget.id)
          setApproveShopTarget(null)
        }}
      />

      {reviewShop && (
        <ShopReviewModal
          shop={reviewShop}
          onClose={() => setReviewShop(null)}
          onApprove={() => {
            setApproveShopTarget(reviewShop)
            setReviewShop(null)
          }}
          onReject={() => {
            setReasonAction({ type: 'reject', shop: reviewShop })
            setReviewShop(null)
          }}
        />
      )}

      {taxShop && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-lg font-semibold">
              Tax info - "{taxShop.name}"
            </h3>
            <input
              className="w-full border rounded px-3 py-2 text-sm"
              placeholder="Tax code (10 digits, optionally -XXX; empty clears)"
              value={taxCode}
              onChange={e => setTaxCode(e.target.value)}
            />
            <select
              className="w-full border rounded px-3 py-2 text-sm"
              value={taxType}
              onChange={e => setTaxType(e.target.value)}
            >
              <option value="household">Household / individual</option>
              <option value="company">Company</option>
            </select>
            <div className="flex justify-end gap-2">
              <button
                className="px-4 py-2 text-sm border rounded"
                onClick={() => setTaxShop(null)}
              >
                Cancel
              </button>
              <button
                disabled={taxMut.isPending}
                className="px-4 py-2 text-sm text-white rounded bg-blue-600 hover:bg-blue-700 disabled:opacity-60"
                onClick={() => taxMut.mutate()}
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {reasonAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-lg font-semibold">
              {reasonAction.type === 'reject' ? 'Reject' : 'Suspend'} "
              {reasonAction.shop.name}"
            </h3>
            <textarea
              className="w-full border rounded px-3 py-2 text-sm min-h-[100px]"
              placeholder="Reason (shown to the shop owner)"
              value={reason}
              onChange={e => setReason(e.target.value)}
            />
            {reasonAction.type === 'reject' && (
              <>
                <div className="flex flex-wrap gap-2">
                  {REJECT_TEMPLATES.map(t => (
                    <button
                      key={t}
                      type="button"
                      className="px-2 py-1 text-xs border rounded-full hover:bg-gray-50"
                      onClick={() => setReason(t)}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-gray-500">
                  A reason of at least 5 characters is required so the owner knows what to fix.
                </p>
              </>
            )}
            <div className="flex justify-end gap-2">
              <button
                className="px-4 py-2 text-sm border rounded"
                onClick={() => {
                  setReasonAction(null)
                  setReason('')
                }}
              >
                Cancel
              </button>
              <button
                disabled={reasonAction.type === 'reject' && reason.trim().length < 5}
                className={`px-4 py-2 text-sm text-white rounded disabled:opacity-50 disabled:cursor-not-allowed ${
                  reasonAction.type === 'reject'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-orange-600 hover:bg-orange-700'
                }`}
                onClick={submitReason}
              >
                {reasonAction.type === 'reject' ? 'Reject' : 'Suspend'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// Ho so dang ky ban hang (wizard o trang Profile) de admin duyet co can cu
const PHOTO_LABEL = { front: 'Document, front', back: 'Document, back', selfie: 'Selfie' }

/** Loaded on request only: each look at somebody's documents is in the audit log. */
function IdentityPhotos({ shopId }: { shopId: number }) {
  const photos = useMutation({
    mutationFn: () => adminShopService.identityPhotos(shopId),
    onError: err => toast.error(apiErrorMessage(err, 'Failed to load the identity photos'))
  })
  return (
    <div>
      <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">Identity</h4>
      {!photos.data ? (
        <button
          className="px-3 py-1.5 text-sm border rounded disabled:opacity-50"
          disabled={photos.isPending}
          onClick={() => photos.mutate()}
        >
          {photos.isPending ? 'Loading...' : 'Show identity photos'}
        </button>
      ) : photos.data.documents.length === 0 ? (
        <p className="text-sm text-amber-800">The owner has not sent identity photos.</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2">
            {photos.data.documents.map(d => (
              <a key={d.kind} href={d.url} target="_blank" rel="noreferrer" className="block text-xs text-gray-600">
                <img
                  src={d.url}
                  alt={PHOTO_LABEL[d.kind]}
                  referrerPolicy="no-referrer"
                  className="mb-1 h-28 w-full rounded border object-cover"
                />
                {PHOTO_LABEL[d.kind]}
              </a>
            ))}
          </div>
          <p className="mt-2 text-xs text-gray-500">
            Sent {fmtDate(photos.data.submitted_at!)}. Check that the face, the name and the owner of the shop match.
          </p>
        </>
      )}
    </div>
  )
}

function ShopReviewModal({
  shop,
  onClose,
  onApprove,
  onReject
}: {
  shop: AdminShop
  onClose: () => void
  onApprove: () => void
  onReject: () => void
}) {
  const pickup = [shop.pickup_address, shop.pickup_ward, shop.pickup_district, shop.pickup_province]
    .filter(Boolean)
    .join(', ')
  const sections: [string, [string, string | null | undefined][]][] = [
    ['Shop', [
      ['Name', shop.name],
      ['Description', shop.description],
      ['Public address', shop.address]
    ]],
    ['Contact', [
      ['Owner', [shop.owner?.name, shop.owner?.email].filter(Boolean).join(' · ')],
      ['Email', shop.contact_email],
      ['Phone', shop.contact_phone]
    ]],
    ['Pickup address', [['Address', pickup]]],
    ['Tax', [
      ['Business type', shop.tax_entity_type === 'company' ? 'Company' : 'Household / individual'],
      ['Tax code', shop.tax_code]
    ]]
  ]
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-label={`Application of ${shop.name}`}
        className="bg-white rounded-xl shadow-xl max-w-lg w-full max-h-[90vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 p-5 border-b">
          <div>
            <h3 className="text-lg font-semibold">{shop.name}</h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Applied {fmtDate(shop.created_at)} · status {shop.status}
            </p>
          </div>
          <button aria-label="Close" onClick={onClose} className="p-1 text-gray-500 hover:text-gray-800">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 space-y-4">
          {shop.rejection_reason && (
            <p className="text-sm text-red-700 bg-red-50 rounded px-3 py-2">
              Previous reason: {shop.rejection_reason}
            </p>
          )}
          {sections.map(([title, rows]) => (
            <div key={title}>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">{title}</h4>
              <dl className="space-y-1.5">
                {rows.map(([k, v]) => (
                  <div key={k} className="grid grid-cols-3 gap-3 text-sm">
                    <dt className="text-gray-500">{k}</dt>
                    <dd className={`col-span-2 break-words ${v ? 'text-gray-900' : 'text-gray-400'}`}>
                      {v || 'Not provided'}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
          <IdentityPhotos shopId={shop.id} />
        </div>
        {shop.status === 'pending' && (
          <div className="flex justify-end gap-2 p-5 border-t">
            <button className="px-4 py-2 text-sm border border-red-200 text-red-600 rounded hover:bg-red-50" onClick={onReject}>
              Reject
            </button>
            <button className="px-4 py-2 text-sm text-white rounded bg-green-600 hover:bg-green-700" onClick={onApprove}>
              Approve
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
