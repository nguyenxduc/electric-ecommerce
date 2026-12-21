import {
  ChevronLeft,
  ChevronRight,
  Expand,
  GitCompareArrows,
  Share2,
  Star,
  Store as StoreIcon,
  X,
  Zap
} from 'lucide-react'
import { createPortal } from 'react-dom'
import { toast } from 'sonner'
import { PLACEHOLDER_IMAGE } from '../../utils/placeholderImage'
import { Link } from 'react-router-dom'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { trackBehavior } from '../../services/behaviorService'
import { useCategories } from '../../hooks/useCategories'
import Payment from './Payment'
import TechnicalDetail from './TechnicalDetail'
import ProductDescription from './ProductDescription'
import ProductImage from './ProductImage'

import type { Product } from '../../types/product'
import { useSimilarProducts } from '../../hooks/useProducts'
import ListProduct from './ListProduct'
import ReviewComponent from './Review'
import { getProductColors } from '../../utils/productColors'
import VariantPicker from './VariantPicker'
import ShopCard from './ShopCard'
import Countdown from '../common/Countdown'
import MoreFromShop from './MoreFromShop'
import RecentlyViewed from './RecentlyViewed'
import { addRecentlyViewed } from '../../utils/recentlyViewed'
import ShopVouchers from '../shop/ShopVouchers'
import ReportProduct from './ReportProduct'
import ProductQuestions from './ProductQuestions'

interface ProductDetailProps {
  product: Product
}

// San pham tuong tu khong nam trong tab: luon hien thanh khoi rieng ben duoi
const INFO_TABS = [
  { key: 'description', label: 'Description' },
  { key: 'technical', label: 'Technical details' },
  { key: 'comment', label: 'Reviews' },
  { key: 'questions', label: 'Questions' }
] as const

const ProductDetail = ({ product }: ProductDetailProps) => {
  // /product/<slug>#reviews (nut "Write review" o don hang) mo thang tab danh gia;
  // #questions (thong bao shop da tra loi) mo tab hoi dap
  const [selectedInfo, setSelectedInfo] = useState(() =>
    window.location.hash === '#reviews'
      ? 'comment'
      : window.location.hash === '#questions'
        ? 'questions'
        : 'description'
  )
  const [mainImage, setMainImage] = useState(
    PLACEHOLDER_IMAGE
  )
  const [selectedColor, setSelectedColor] = useState<string>('')
  const [expanded, setExpanded] = useState(false)
  const [selectedVariantId, setSelectedVariantId] = useState<number | null>(
    null
  )
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const variants = product.variants ?? []
  const selectedVariant =
    variants.find(v => v.id === selectedVariantId) ?? null
  const visibleCount = expanded ? product.specs.length : 5

  const { data: similarProducts } = useSimilarProducts(Number(product.id), 6)
  const { data: categories } = useCategories()
  const category = useMemo(
    () => categories?.find(c => Number(c.id) === Number(product.category_id)),
    [categories, product.category_id]
  )
  const images = useMemo(
    () => (product.img?.length ? product.img : [PLACEHOLDER_IMAGE]),
    [product.img]
  )
  const activeImageIndex = Math.max(0, images.indexOf(mainImage))

  useEffect(() => {
    if (!lightboxOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxOpen(false)
      if (e.key === 'ArrowRight' && images.length > 1) {
        setMainImage(images[(activeImageIndex + 1) % images.length])
      }
      if (e.key === 'ArrowLeft' && images.length > 1) {
        setMainImage(
          images[(activeImageIndex - 1 + images.length) % images.length]
        )
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [lightboxOpen, images, activeImageIndex])

  const handleShare = async () => {
    const url = window.location.href
    try {
      if (navigator.share) {
        await navigator.share({ title: product.name, url })
      } else {
        await navigator.clipboard.writeText(url)
        toast.success('Product link copied')
      }
    } catch {
      // Nguoi dung huy chia se
    }
  }

  const colors = useMemo(
    () => getProductColors(product.available_colors, product.color),
    [product.available_colors, product.color]
  )

  useEffect(() => {
    // Scroll to top only when the product changes, not on every render or tab switch
    if (window.location.hash === '#reviews') {
      const toReviews = () => document.getElementById('reviews')?.scrollIntoView()
      toReviews()
      // The shop / "More from" tai sau va day muc danh gia xuong: cuon lai moi
      // lan trang doi chieu cao trong 10s dau, dung ngay khi nguoi dung tu cuon
      const ro = new ResizeObserver(toReviews)
      // body cao co dinh bang viewport; noi dung lon dan nam trong #root
      ro.observe(document.getElementById('root') ?? document.body)
      const stop = () => {
        ro.disconnect()
        window.removeEventListener('wheel', stop)
        window.removeEventListener('touchstart', stop)
      }
      window.addEventListener('wheel', stop, { once: true })
      window.addEventListener('touchstart', stop, { once: true })
      const timer = setTimeout(stop, 10000)
      return () => {
        clearTimeout(timer)
        stop()
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [product?.id])

  useEffect(() => {
    if (product?.id) addRecentlyViewed(Number(product.id))
  }, [product?.id])

  useEffect(() => {
    if (product?.id) {
      trackBehavior('view', product.id, { source: 'product_detail' })
    }
  }, [product?.id])

  useEffect(() => {
    if (product?.img?.length > 0) {
      setMainImage(product.img[0])
    }
    if (colors.length > 0) {
      setSelectedColor(colors[0].name)
    } else {
      setSelectedColor('')
    }
  }, [product, colors])

  useEffect(() => {
    setSelectedVariantId(null)
  }, [product?.id])

  // Huong hieu ung khi doi anh chinh: anh phia sau -> truot tu phai vao
  const mainIndex = Math.max(0, product.img.indexOf(mainImage))
  const galleryRef = useRef({ index: mainIndex, cls: '' })
  if (galleryRef.current.index !== mainIndex) {
    galleryRef.current = {
      index: mainIndex,
      cls: mainIndex > galleryRef.current.index ? 'gallery-in-right' : 'gallery-in-left'
    }
  }

  // Gach chan tab truot: do vi tri/do rong nut tab dang chon
  const tabsRef = useRef<HTMLDivElement>(null)
  const [tabBar, setTabBar] = useState<{ left: number; width: number } | null>(null)
  const [tabBarAnimate, setTabBarAnimate] = useState(false)
  useLayoutEffect(() => {
    const el = tabsRef.current?.querySelector<HTMLElement>(`[data-tab="${selectedInfo}"]`)
    if (!el) return
    const place = () => setTabBar({ left: el.offsetLeft, width: el.offsetWidth })
    place()
    const id = requestAnimationFrame(() => setTabBarAnimate(true))
    window.addEventListener('resize', place)
    return () => {
      cancelAnimationFrame(id)
      window.removeEventListener('resize', place)
    }
  }, [selectedInfo])

  return (
    <div className="pt-5 sm:pt-8 pb-24 lg:pb-16">
      <div className="section-wrap">
        {/* Breadcrumb dieu huong */}
        <nav
          aria-label="Breadcrumb"
          className="mb-5 flex flex-wrap items-center gap-1.5 text-xs sm:text-sm text-gray-500"
        >
          <Link to="/" className="hover:text-ink transition-colors">
            Home
          </Link>
          <ChevronRight className="h-3.5 w-3.5 text-gray-400" aria-hidden="true" />
          <Link
            to={category ? `/collection/${category.slug || category.id}` : '/collection/all'}
            className="hover:text-ink transition-colors"
          >
            {category?.name || 'Products'}
          </Link>
          <ChevronRight className="h-3.5 w-3.5 text-gray-400" aria-hidden="true" />
          <span className="truncate max-w-[240px] sm:max-w-md font-medium text-ink">
            {product.name}
          </span>
        </nav>

        <div>
          <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_1fr_340px] gap-8 lg:gap-10">
            {/* Image Gallery */}
            <div className="lg:col-span-1 space-y-4">
              {/* Anh chinh: bam de phong to (lightbox). Vien xam nhat + bong mo; ring ve
                  ngoai (khong inset): lop animation ben trong co nen rieng se che ring inset. */}
              <button
                type="button"
                onClick={() => setLightboxOpen(true)}
                aria-label="Zoom product image"
                className="group relative block w-full aspect-square cursor-zoom-in overflow-hidden rounded-3xl bg-[#f3f1ec] shadow-[0_24px_60px_-32px_rgb(23_24_27/0.35)] ring-1 ring-gray-200"
              >
                {/* Lop animation (transform/opacity) tao nhom ve rieng: mix-blend-multiply
                    cua anh chi hoa voi nen cua chinh lop nay. Thieu bg thi nen trang cua
                    anh san pham lo ra o anh lon (anh nho van hoa vao nen be). */}
                <div key={mainImage} className={`absolute inset-0 bg-[#f3f1ec] ${galleryRef.current.cls}`}>
                  <ProductImage
                    src={mainImage}
                    alt={product.name}
                    className="h-full w-full object-contain p-8 mix-blend-multiply transition-transform duration-300 ease-out group-hover:scale-[1.03]"
                  />
                </div>
                <span className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-white/90 px-3 py-1.5 text-xs font-medium text-ink shadow-sm ring-1 ring-gray-200/80 opacity-85 group-hover:opacity-100">
                  <Expand className="h-3.5 w-3.5" aria-hidden="true" />
                  Zoom
                </span>
              </button>
              {product.img.length > 1 && (
                // Chua padding 6px quanh dai anh nho: vien chon (ring-1 + offset-2 = 3px)
                // nam ngoai o anh, overflow-x-auto tung cat mat mep tren va anh sat le
                <div className="-mx-1.5 flex gap-3 overflow-x-auto px-1.5 py-1.5 [scrollbar-width:thin]">
                  {product.img.map((image, index) => (
                    <button
                      key={index}
                      onClick={() => setMainImage(image)}
                      aria-label={`Show image ${index + 1}`}
                      aria-pressed={mainImage === image}
                      className={`flex-shrink-0 w-20 h-20 rounded-xl overflow-hidden bg-[#f3f1ec] ring-1 ring-offset-2 ring-offset-paper ${
                        mainImage === image ? 'ring-ink' : 'ring-transparent hover:ring-gray-300'
                      }`}
                    >
                      <ProductImage
                        src={image}
                        alt={`${product.name} ${index + 1}`}
                        className="w-full h-full object-contain p-1.5 mix-blend-multiply"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Product Info */}
            <div className="lg:col-span-1 space-y-6">
              <div>
                <h1 className="text-3xl lg:text-[40px] leading-[1.1] font-extrabold tracking-tight text-ink mb-4">
                  {product.name}
                </h1>
                <div className="flex flex-wrap items-center gap-4 mb-5">
                  <div className="flex items-center gap-1.5">
                    <Star className="w-4 h-4 fill-amber-400 text-amber-400" aria-hidden="true" />
                    <span className="font-semibold text-ink price">
                      {product.rating
                        ? parseFloat(String(product.rating)).toFixed(1)
                        : '0.0'}
                    </span>
                  </div>
                  <div className="text-sm text-gray-600">
                    <span className="font-medium text-ink price">{product.sold}</span> sold
                  </div>
                  <div className="ml-auto flex items-center gap-2">
                    <Link
                      to={
                        category
                          ? `/collection/${category.slug || category.id}`
                          : '/collection/all'
                      }
                      className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-medium text-gray-700 ring-1 ring-gray-200 hover:text-ink hover:ring-ink"
                    >
                      <GitCompareArrows className="h-3.5 w-3.5" aria-hidden="true" />
                      Compare
                    </Link>
                    <button
                      type="button"
                      onClick={handleShare}
                      className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-medium text-gray-700 ring-1 ring-gray-200 hover:text-ink hover:ring-ink"
                      aria-label="Share product"
                    >
                      <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Share
                    </button>
                  </div>
                </div>
                {product.shop && (
                  <Link
                    to={`/shop/${product.shop.slug}`}
                    className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-blue-600"
                  >
                    <StoreIcon className="w-4 h-4" />
                    Sold by{' '}
                    <span className="font-medium text-blue-600">{product.shop.name}</span>
                  </Link>
                )}
              </div>

              {product.shop && <ShopVouchers slug={product.shop.slug} />}

              {/* Color Selection */}
              {colors && colors.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-gray-700 mb-3">
                    Color
                  </h3>
                  <div className="flex gap-3">
                    {colors.map(c => (
                      <button
                        key={c.name}
                        type="button"
                        onClick={() => setSelectedColor(c.name)}
                        aria-label={c.name}
                        aria-pressed={c.name === selectedColor}
                        // Vien chon mong (ring-1 + khe offset-2) cung kieu anh nho; vien
                        // nhat border-black/10 de mau sang (trang, bac) khong chim vao nen
                        className={`h-9 w-9 rounded-full border border-black/10 ring-1 ring-offset-2 ring-offset-paper transition-shadow ${
                          c.name === selectedColor
                            ? 'ring-ink'
                            : 'ring-transparent hover:ring-gray-300'
                        }`}
                        style={{ backgroundColor: c.code }}
                        title={c.name}
                      />
                    ))}
                  </div>
                </div>
              )}

              {variants.length > 0 && (
                <div id="variant-picker" className="scroll-mt-24">
                <VariantPicker
                  key={product.id}
                  variants={variants}
                  selectedId={selectedVariantId}
                  onSelect={setSelectedVariantId}
                />
                </div>
              )}

              {/* Specifications */}
              {product.specs && product.specs.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-gray-700 mb-3">
                    Key Specifications
                  </h3>
                  {/* Bang thong so: chi duong ke ngang manh (tren, giua cac dong, duoi), khong vien doc */}
                  <dl className="divide-y divide-gray-200 border-y border-gray-200">
                    {product.specs.slice(0, visibleCount).map(s => (
                      <div
                        key={s.label}
                        className="flex items-baseline justify-between gap-4 py-2.5"
                      >
                        <dt className="text-sm text-gray-500">{s.label}</dt>
                        <dd className="text-right text-sm font-medium text-ink">
                          {s.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  {product.specs.length > 5 && (
                    <button
                      type="button"
                      className="mt-3 text-sm font-medium text-ink underline-offset-4 hover:underline"
                      onClick={() => setExpanded(!expanded)}
                    >
                      {expanded
                        ? 'Show Less'
                        : `Show All ${product.specs.length} Specifications`}
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Cot mua hang dinh khi cuon tren desktop (ca link Report, de khong bi khung gia che) */}
            <div className="lg:col-span-1 lg:sticky lg:top-24 lg:self-start space-y-3">
              {product.flash_sale?.active && product.flash_sale.ends_at && (
                <div
                  data-testid="flash-banner"
                  className="mb-3 flex items-center justify-between rounded-2xl bg-sale-600 px-4 py-2.5 text-white"
                >
                  <span className="flex items-center gap-1.5 font-bold">
                    <Zap className="w-4 h-4 fill-current" />
                    Flash Sale
                  </span>
                  <span className="flex items-center gap-2 text-sm">
                    Ends in
                    <Countdown endsAt={product.flash_sale.ends_at} className="bg-black/30 rounded px-2 py-0.5 font-bold" />
                  </span>
                </div>
              )}
              <Payment
                discount={product.discount}
                price={product.price}
                final_price={product.final_price}
                discount_percentage={product.discount_percentage}
                selectedColor={selectedColor}
                colors={colors}
                id={product.id}
                quantity={product.quantity}
                variants={variants}
                selectedVariant={selectedVariant}
              />
              {!product.is_owner && <ReportProduct productId={product.id} />}
            </div>
          </div>
        </div>

        {product.shop && <ShopCard slug={product.shop.slug} />}
        {product.shop && (
          <MoreFromShop slug={product.shop.slug} shopName={product.shop.name} excludeId={product.id} />
        )}

        {/* Tabs Section */}
        <div id="reviews" className="mt-12 scroll-mt-24">
          {/* Tab: gach chan ink truot ngang sang tab dang chon (cung kieu thanh category) */}
          <nav className="border-b border-gray-200">
            <div
              ref={tabsRef}
              role="tablist"
              aria-label="Product information"
              className="relative -mb-px flex gap-6 overflow-x-auto whitespace-nowrap [scrollbar-width:none] sm:gap-8 [&::-webkit-scrollbar]:hidden"
            >
              {INFO_TABS.map(t => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={selectedInfo === t.key}
                  data-tab={t.key}
                  onClick={() => setSelectedInfo(t.key)}
                  className={`pb-4 text-[15px] transition-colors duration-300 ${
                    selectedInfo === t.key ? 'font-semibold text-ink' : 'text-gray-500 hover:text-ink'
                  }`}
                >
                  {t.label}
                </button>
              ))}
              {tabBar && (
                <span
                  aria-hidden
                  className={`pointer-events-none absolute bottom-0 left-0 h-0.5 rounded-full bg-ink ${
                    tabBarAnimate ? 'transition-[transform,width] duration-300 ease-out' : ''
                  }`}
                  style={{ width: tabBar.width, transform: `translateX(${tabBar.left}px)` }}
                />
              )}
            </div>
          </nav>
          <div key={selectedInfo} className="tab-in mt-8">
            {selectedInfo === 'description' && (
              <ProductDescription description={product.description} productName={product.name} />
            )}
            {selectedInfo === 'technical' && (
              <TechnicalDetail specs={product.specs_detail} />
            )}
            {selectedInfo === 'comment' && (
              <ReviewComponent productId={Number(product.id)} shopName={product.shop?.name} />
            )}
            {selectedInfo === 'questions' && (
              <ProductQuestions productId={Number(product.id)} isOwner={!!product.is_owner} />
            )}
          </div>
        </div>

        {/* San pham tuong tu luon hien ben duoi thay vi giau trong tab */}
        {similarProducts && similarProducts.products.length > 0 && (
          <ListProduct
            title="Similar products"
            sectionLabel="You might also like"
            products={similarProducts}
          />
        )}

        <div className="mt-10">
          <RecentlyViewed key={product.id} excludeId={Number(product.id)} />
        </div>
      </div>

      {/* Lightbox xem anh toan man hinh */}
      {lightboxOpen &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${product.name} image gallery`}
            className="fixed inset-0 z-[100] flex items-center justify-center bg-ink/90 p-4 backdrop-blur-sm"
            onClick={() => setLightboxOpen(false)}
          >
            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
              aria-label="Close image preview"
              className="fixed right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
            >
              <X className="h-5 w-5" />
            </button>

            {images.length > 1 && (
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation()
                  setMainImage(
                    images[(activeImageIndex - 1 + images.length) % images.length]
                  )
                }}
                aria-label="Previous image"
                className="fixed left-4 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
              >
                <ChevronLeft className="h-6 w-6" />
              </button>
            )}

            <div
              className="relative flex max-h-[85vh] max-w-4xl flex-col items-center"
              onClick={e => e.stopPropagation()}
            >
              <img
                src={mainImage}
                alt={product.name}
                className="max-h-[78vh] w-auto rounded-2xl bg-white object-contain p-4"
              />
              {images.length > 1 && (
                <p className="mt-3 text-xs font-medium text-white/80 price">
                  {activeImageIndex + 1} / {images.length}
                </p>
              )}
            </div>

            {images.length > 1 && (
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation()
                  setMainImage(images[(activeImageIndex + 1) % images.length])
                }}
                aria-label="Next image"
                className="fixed right-4 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
              >
                <ChevronRight className="h-6 w-6" />
              </button>
            )}
          </div>,
          document.body
        )}
    </div>
  )
}

export default ProductDetail
