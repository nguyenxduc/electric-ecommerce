import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

const ROUTE_TITLES: Array<[RegExp, string]> = [
  [/^\/$/, 'Tech Shop — Verified Tech Marketplace'],
  [/^\/collection\//, 'Shop All — Tech Shop'],
  [/^\/product\//, 'Product Details — Tech Shop'],
  [/^\/flash-sale/, 'Flash Sale — Tech Shop'],
  [/^\/shops/, 'Verified Shops — Tech Shop'],
  [/^\/shop\//, 'Shop Storefront — Tech Shop'],
  [/^\/compare/, 'Compare Products — Tech Shop'],
  [/^\/cart/, 'Your Cart — Tech Shop'],
  [/^\/checkout/, 'Checkout — Tech Shop'],
  [/^\/payment-result/, 'Payment Status — Tech Shop'],
  [/^\/profile/, 'My Account — Tech Shop'],
  [/^\/seller/, 'Seller Center — Tech Shop'],
  [/^\/admin/, 'Admin Panel — Tech Shop']
]

// Cuon len dau trang khi doi route (bo qua khi nhay hash #reviews/#questions)
// va cap nhat document.title theo trang hien tai.
export default function RouteEffects() {
  const { pathname, hash } = useLocation()

  useEffect(() => {
    if (!hash) {
      window.scrollTo({ top: 0, behavior: 'auto' })
    }
  }, [pathname, hash])

  useEffect(() => {
    const matched = ROUTE_TITLES.find(([pattern]) => pattern.test(pathname))
    document.title = matched ? matched[1] : 'Tech Shop'
  }, [pathname])

  return null
}
