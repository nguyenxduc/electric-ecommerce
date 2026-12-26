const round2 = (n: number) => Math.round(n * 100) / 100

interface OrderMoney {
  total: number
  shippingFee?: number
  products: { price?: number; quantity?: number }[]
}

export const orderSubtotal = (o: OrderMoney) =>
  o.products.reduce((s, p) => s + Number(p.price ?? 0) * (p.quantity ?? 1), 0)

// Giam gia (voucher/hang thanh vien) = tam tinh + phi ship - tong thanh toan
export const orderDiscount = (o: OrderMoney) =>
  Math.max(0, round2(orderSubtotal(o) + (o.shippingFee ?? 0) - o.total))

export interface OrderVouchers {
  shopDiscount?: number
  shopVoucher?: string
  platformDiscount?: number
  platformVoucher?: string
}

// What makes up the discount of one order. The amounts of the two vouchers are
// stored with the order, the rest is the member discount.
export const discountLines = (discount: number, o: OrderVouchers) => {
  const { shopDiscount = 0, platformDiscount = 0 } = o
  const withCode = (label: string, code?: string) => (code ? `${label} (${code})` : label)
  return [
    { label: withCode('Shop voucher', o.shopVoucher), amount: shopDiscount },
    { label: withCode('Platform voucher', o.platformVoucher), amount: platformDiscount },
    { label: 'Member discount', amount: round2(discount - shopDiscount - platformDiscount) }
  ].filter(line => line.amount > 0)
}
