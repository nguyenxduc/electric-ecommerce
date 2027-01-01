import { Suspense, lazy, useEffect } from 'react'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Toaster, toast } from 'sonner'

import ErrorBoundary from './client/components/common/ErrorBoundary'
import RouteEffects from './routing/RouteEffects'
import RequireRole from './routing/RequireRole'
import UserLayout from './client/layout/UserLayout'
import Home from './client/pages/Home'
import Collection from './client/pages/Collection'
import Detail from './client/pages/Detail'
import NotFound from './client/pages/NotFound'

// Lazy-load cac trang it truy cap ngay o lan tai dau (Seller, Admin, Checkout, Profile...)
// de giam manh bundle JS ban dau cua trang chu storefront.
const Profile = lazy(() => import('./client/pages/Profile'))
const Checkout = lazy(() => import('./client/pages/Checkout'))
const Compare = lazy(() => import('./client/pages/Compare'))
const PaymentResult = lazy(() => import('./client/pages/PaymentResult'))
const KycMock = lazy(() => import('./client/pages/KycMock'))
const Cart = lazy(() => import('./client/pages/Cart'))
const ShopPublic = lazy(() => import('./client/pages/ShopPublic'))
const FlashSalePage = lazy(() => import('./client/pages/FlashSalePage'))
const Shops = lazy(() => import('./client/pages/Shops'))

const SellerLayout = lazy(() => import('./seller/components/SellerLayout'))
const SellerDashboard = lazy(() => import('./seller/pages/dashboard'))
const SellerProductsList = lazy(() => import('./seller/pages/products/List'))
const SellerOrdersList = lazy(() => import('./seller/pages/orders/List'))
const SellerShopProfile = lazy(() => import('./seller/pages/shop/Profile'))
const SellerCouponsList = lazy(() => import('./seller/pages/coupons/List'))
const SellerTax = lazy(() => import('./seller/pages/tax/Tax'))
const SellerReturnsList = lazy(() => import('./seller/pages/returns/List'))
const SellerFinance = lazy(() => import('./seller/pages/finance/Finance'))
const SellerReviewsList = lazy(() => import('./seller/pages/reviews/List'))
const SellerQuestionsList = lazy(() => import('./seller/pages/questions/List'))

const AdminLayout = lazy(() => import('./admin/components/AdminLayout'))
const AdminProductsList = lazy(() => import('./admin/pages/products/List'))
const AdminProductEdit = lazy(() => import('./admin/pages/products/Edit'))
const AdminProductCreate = lazy(() => import('./admin/pages/products/Create'))
const AdminCategoriesList = lazy(() => import('./admin/pages/categories/List'))
const AdminCategoryCreate = lazy(
  () => import('./admin/pages/categories/Create')
)
const AdminCategoryEdit = lazy(() => import('./admin/pages/categories/Edit'))
const AdminOrdersList = lazy(() => import('./admin/pages/orders/List'))
const AdminOrderDetail = lazy(() => import('./admin/pages/orders/Detail'))
const AdminProductReviews = lazy(
  () => import('./admin/pages/reviews/ProductReviews')
)
const AdminDashboard = lazy(() => import('./admin/pages/dashboard'))
const AdminCouponsList = lazy(() => import('./admin/pages/coupons/List'))
const AdminCouponEdit = lazy(() => import('./admin/pages/coupons/Edit'))
const AdminCouponCreate = lazy(() => import('./admin/pages/coupons/Create'))
const AdminCustomersList = lazy(() => import('./admin/pages/customers/List'))
const AdminCustomerTiersPage = lazy(
  () => import('./admin/pages/customers/Tiers')
)
const AdminFiltersList = lazy(() => import('./admin/pages/filters/List'))
const AdminFilterCreate = lazy(() => import('./admin/pages/filters/Create'))
const AdminFilterEdit = lazy(() => import('./admin/pages/filters/Edit'))
const AdminFilterKeysList = lazy(() => import('./admin/pages/filterKeys/List'))
const AdminFilterKeyCreate = lazy(
  () => import('./admin/pages/filterKeys/Create')
)
const AdminFilterKeyEdit = lazy(() => import('./admin/pages/filterKeys/Edit'))
const AdminSettingsList = lazy(() => import('./admin/pages/settings/List'))
const AdminChatList = lazy(() => import('./admin/pages/chat/List'))
const AdminAuditLogList = lazy(() => import('./admin/pages/audit/List'))
const AdminAiFeedbackList = lazy(() => import('./admin/pages/ai-feedback/List'))
const AdminHealthPage = lazy(() => import('./admin/pages/health'))
const AdminNotificationsList = lazy(
  () => import('./admin/pages/notifications/List')
)
const AdminShopsList = lazy(() => import('./admin/pages/shops/List'))
const AdminCodPage = lazy(() => import('./admin/pages/cod'))
const AdminFraudPage = lazy(() => import('./admin/pages/fraud'))
const AdminReportsPage = lazy(() => import('./admin/pages/reports'))
const AdminReturnsPage = lazy(() => import('./admin/pages/returns'))
const AdminRefundsPage = lazy(() => import('./admin/pages/refunds'))
const AdminPayoutsPage = lazy(() => import('./admin/pages/payouts'))
const AdminTaxPage = lazy(() => import('./admin/pages/tax'))

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30 * 1000,
      retry: 1,
      refetchOnWindowFocus: false
    }
  }
})

function PageFallback() {
  return (
    <div
      className="flex min-h-[50vh] items-center justify-center"
      role="status"
      aria-label="Loading page"
    >
      <div className="h-7 w-7 animate-spin rounded-full border-2 border-gray-300 border-t-ink" />
    </div>
  )
}

function App() {
  // Thong bao de lai truoc khi trang tai lai (vd. bi khoa tai khoan, xem lib/axios.ts)
  useEffect(() => {
    try {
      const notice = sessionStorage.getItem('auth_notice')
      if (notice) {
        sessionStorage.removeItem('auth_notice')
        toast.error(notice, { duration: 10000 })
      }
    } catch {
      // sessionStorage bi chan: bo qua
    }
  }, [])

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <RouteEffects />
          <Toaster position="top-right" closeButton richColors />
          <Suspense fallback={<PageFallback />}>
            <Routes>
              <Route path="/" element={<UserLayout />}>
                <Route index element={<Home />} />
                <Route path="/product/:slug" element={<Detail />} />
                <Route path="/profile" element={<Profile />} />
                <Route path="/collection/:collection" element={<Collection />} />
                <Route path="/compare" element={<Compare />} />
                <Route path="/cart" element={<Cart />} />
                <Route path="/checkout" element={<Checkout />} />
                <Route path="/payment-result" element={<PaymentResult />} />
                <Route path="/kyc/mock/:reference" element={<KycMock />} />
                <Route path="/shop/:slug" element={<ShopPublic />} />
                <Route path="/flash-sale" element={<FlashSalePage />} />
                <Route path="/shops" element={<Shops />} />
                <Route path="*" element={<NotFound />} />
              </Route>
              <Route
                path="/seller"
                element={
                  <RequireRole allow={['seller', 'admin']}>
                    <SellerLayout />
                  </RequireRole>
                }
              >
                <Route index element={<SellerDashboard />} />
                <Route path="products">
                  <Route index element={<SellerProductsList />} />
                  <Route
                    path="new"
                    element={<AdminProductCreate basePath="/seller/products" />}
                  />
                  <Route
                    path=":id"
                    element={<AdminProductEdit basePath="/seller/products" />}
                  />
                </Route>
                <Route path="orders">
                  <Route index element={<SellerOrdersList />} />
                  <Route path=":id" element={<AdminOrderDetail />} />
                </Route>
                <Route path="coupons" element={<SellerCouponsList />} />
                <Route path="returns" element={<SellerReturnsList />} />
                <Route path="reviews" element={<SellerReviewsList />} />
                <Route path="questions" element={<SellerQuestionsList />} />
                <Route path="chat" element={<AdminChatList scope="seller" />} />
                <Route path="shop" element={<SellerShopProfile />} />
                <Route path="tax" element={<SellerTax />} />
                <Route path="finance" element={<SellerFinance />} />
              </Route>
              <Route
                path="/admin"
                element={
                  <RequireRole allow={['admin']}>
                    <AdminLayout />
                  </RequireRole>
                }
              >
                <Route index element={<AdminDashboard />} />
                <Route path="products">
                  <Route index element={<AdminProductsList />} />
                  <Route path="new" element={<AdminProductCreate />} />
                  <Route path=":id" element={<AdminProductEdit />} />
                  <Route path=":id/reviews" element={<AdminProductReviews />} />
                </Route>
                <Route path="coupons">
                  <Route index element={<AdminCouponsList />} />
                  <Route path=":id" element={<AdminCouponEdit />} />
                  <Route path="new" element={<AdminCouponCreate />} />
                </Route>
                <Route path="customers">
                  <Route index element={<AdminCustomersList />} />
                  <Route path="tiers" element={<AdminCustomerTiersPage />} />
                </Route>
                <Route path="categories">
                  <Route index element={<AdminCategoriesList />} />
                  <Route path="new" element={<AdminCategoryCreate />} />
                  <Route path=":id" element={<AdminCategoryEdit />} />
                </Route>
                <Route path="filters">
                  <Route index element={<AdminFiltersList />} />
                  <Route path="new" element={<AdminFilterCreate />} />
                  <Route path=":id" element={<AdminFilterEdit />} />
                </Route>
                <Route path="filter-keys">
                  <Route index element={<AdminFilterKeysList />} />
                  <Route path="create" element={<AdminFilterKeyCreate />} />
                  <Route path=":id/edit" element={<AdminFilterKeyEdit />} />
                </Route>
                <Route path="orders">
                  <Route index element={<AdminOrdersList />} />
                  <Route path=":id" element={<AdminOrderDetail />} />
                </Route>
                <Route path="shops" element={<AdminShopsList />} />
                <Route path="chat" element={<AdminChatList />} />
                <Route path="audit-logs" element={<AdminAuditLogList />} />
                <Route path="ai-feedback" element={<AdminAiFeedbackList />} />
                <Route path="health" element={<AdminHealthPage />} />
                <Route
                  path="notifications"
                  element={<AdminNotificationsList />}
                />
                <Route path="cod" element={<AdminCodPage />} />
                <Route path="fraud" element={<AdminFraudPage />} />
                <Route path="reports" element={<AdminReportsPage />} />
                <Route path="returns" element={<AdminReturnsPage />} />
                <Route path="refunds" element={<AdminRefundsPage />} />
                <Route path="payouts" element={<AdminPayoutsPage />} />
                <Route path="tax" element={<AdminTaxPage />} />
                <Route path="settings" element={<AdminSettingsList />} />
              </Route>
            </Routes>
          </Suspense>
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  )
}

export default App
