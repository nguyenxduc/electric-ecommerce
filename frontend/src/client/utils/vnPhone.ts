// Same rule as normalizeVnPhone in the backend: 0xxxxxxxxx, +84 and 84 accepted
export const isVnPhone = (raw: string) => {
  let p = raw.replace(/[\s.\-()]/g, '')
  if (p.startsWith('+84')) p = '0' + p.slice(3)
  else if (p.startsWith('84') && p.length === 11) p = '0' + p.slice(2)
  return /^0\d{9}$/.test(p)
}
