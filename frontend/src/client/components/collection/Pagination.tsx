import { ChevronLeft, ChevronRight } from 'lucide-react'

interface PaginationProps {
  currentPage: number
  totalPages: number
  onPageChange: (page: number) => void
  total?: number
  pageSize?: number
}

// Sinh danh sach so trang gon voi dau "..." (luon giu trang dau, trang cuoi va lan can trang hien tai)
function buildPages(current: number, total: number): Array<number | 'ellipsis'> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1)
  }
  const pages: Array<number | 'ellipsis'> = [1]
  const start = Math.max(2, current - 1)
  const end = Math.min(total - 1, current + 1)

  if (start > 2) pages.push('ellipsis')
  for (let p = start; p <= end; p++) pages.push(p)
  if (end < total - 1) pages.push('ellipsis')
  pages.push(total)
  return pages
}

const Pagination = ({
  currentPage,
  totalPages,
  onPageChange
}: PaginationProps) => {
  const safeTotalPages = Math.max(1, totalPages)
  const pages = buildPages(currentPage, safeTotalPages)

  return (
    <nav
      className="flex flex-col items-center gap-3 sm:flex-row sm:justify-between"
      aria-label="Product pages"
    >
      <p className="text-sm text-gray-500 price">
        Page {currentPage} of {safeTotalPages}
      </p>

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onPageChange(currentPage - 1)}
          disabled={currentPage <= 1}
          aria-label="Previous page"
          className="inline-flex h-9 w-9 items-center justify-center rounded-full text-gray-600 hover:bg-white hover:text-ink hover:ring-1 hover:ring-gray-200 disabled:pointer-events-none disabled:opacity-35"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </button>

        {pages.map((item, idx) =>
          item === 'ellipsis' ? (
            <span
              key={`e-${idx}`}
              className="inline-flex h-9 w-8 items-center justify-center text-sm text-gray-400 select-none"
              aria-hidden="true"
            >
              …
            </span>
          ) : (
            <button
              key={item}
              type="button"
              onClick={() => onPageChange(item)}
              aria-current={item === currentPage ? 'page' : undefined}
              className={`price inline-flex h-9 min-w-9 items-center justify-center rounded-full px-2.5 text-sm font-medium transition-colors ${
                item === currentPage
                  ? 'bg-ink text-white shadow-sm'
                  : 'text-gray-600 hover:bg-white hover:text-ink hover:ring-1 hover:ring-gray-200'
              }`}
            >
              {item}
            </button>
          )
        )}

        <button
          type="button"
          onClick={() => onPageChange(currentPage + 1)}
          disabled={currentPage >= safeTotalPages}
          aria-label="Next page"
          className="inline-flex h-9 w-9 items-center justify-center rounded-full text-gray-600 hover:bg-white hover:text-ink hover:ring-1 hover:ring-gray-200 disabled:pointer-events-none disabled:opacity-35"
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </nav>
  )
}

export default Pagination
