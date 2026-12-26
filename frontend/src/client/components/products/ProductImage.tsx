import { useEffect, useState } from 'react'
import { PLACEHOLDER_IMAGE } from '../../utils/placeholderImage'

const PLACEHOLDER = PLACEHOLDER_IMAGE

type ProductImageProps = {
  src: string
  alt: string
  className?: string
  /** O san pham nho: xin CDN ban cao 358px, khong cat (nhe hon khoang 6 lan ban 960px) */
  card?: boolean
}

const cardSrc = (src: string) => src.replace('/rs:fill:0:960/', '/rs:fill:0:358/')

/** External product CDNs (Best Buy, Apple, etc.) often block hotlinking without referrer policy. */
const ProductImage = ({ src, alt, className = '', card = false }: ProductImageProps) => {
  const wanted = (card ? cardSrc(src) : src) || PLACEHOLDER
  const [currentSrc, setCurrentSrc] = useState(wanted)

  useEffect(() => {
    setCurrentSrc(wanted)
  }, [wanted])

  return (
    <img
      src={currentSrc}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      className={className}
      onError={() => {
        // Ban nho loi -> anh goc -> anh thay the
        if (currentSrc !== PLACEHOLDER) setCurrentSrc(currentSrc !== src && src ? src : PLACEHOLDER)
      }}
    />
  )
}

export default ProductImage
