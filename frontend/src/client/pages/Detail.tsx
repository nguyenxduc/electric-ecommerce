import { useEffect } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AlertCircle, PackageX, RotateCcw } from 'lucide-react'
import ProductDetail from '../components/products/ProductDetail'
import { useProductById } from '../hooks/useProducts'
import { ProductDetailSkeleton } from '../components/common/LoadingSkeleton'
import { parseProductIdFromSlug } from '../utils/productSlug'
import { apiErrorResponse } from '../../lib/apiError'

const Detail = () => {
  const { slug } = useParams<{ slug: string }>()
  const productId = parseProductIdFromSlug(slug)

  const {
    data: product,
    isLoading,
    error,
    refetch
  } = useProductById(productId || 0)

  useEffect(() => {
    if (product?.name) {
      document.title = `${product.name} — Tech Shop`
    }
  }, [product?.name])

  if (isLoading) {
    return <ProductDetailSkeleton />
  }

  // Slug sai hoac API 404 (san pham bi an/xoa): bao het hang than thien thay vi loi
  if (!productId || apiErrorResponse(error).status === 404) {
    return (
      <div className="section-wrap flex min-h-[60vh] items-center justify-center py-16">
        <div className="w-full max-w-md rounded-3xl bg-white p-8 sm:p-10 text-center ring-1 ring-gray-200/80">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-paper text-gray-500">
            <PackageX className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-2xl font-bold text-ink">
            This product is no longer available
          </h1>
          <p className="mt-2 text-sm text-gray-600">
            It may have been removed or hidden by the shop.
          </p>
          <Link to="/collection/all" className="btn-primary mt-6">
            Browse products
          </Link>
        </div>
      </div>
    )
  }

  if (error || !product) {
    return (
      <div className="section-wrap flex min-h-[60vh] items-center justify-center py-16">
        <div className="w-full max-w-md rounded-3xl bg-white p-8 sm:p-10 text-center ring-1 ring-gray-200/80">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-sale-50 text-sale-600">
            <AlertCircle className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-xl font-bold text-ink">
            Couldn&apos;t load product details
          </h1>
          <p className="mt-2 text-sm text-gray-600">
            Please check your connection and try again.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => refetch()}
              className="btn-primary"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Try again
            </button>
            <Link to="/collection/all" className="btn-secondary">
              Browse products
            </Link>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div>
      <ProductDetail product={product} />
    </div>
  )
}

export default Detail
