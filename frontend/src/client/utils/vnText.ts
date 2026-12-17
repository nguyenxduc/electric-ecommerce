// Helper tieng Viet duy nhat cua frontend (backend dung lib/vietnamese.js):
// bo dau + đ→d + chu thuong + gon khoang trang, dung de loc/so khop khong dau.
export const foldVietnamese = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

// --- Ten don vi hanh chinh (mirror backend/services/location.service.js) ---

// Tien to hanh chinh: [dang co dau, dang khong dau]. Phai so theo dau vi nhieu ten
// that bat dau bang chu trung tien to khi bo dau: "Phương Liệt" (khac Phường),
// "Quan Sơn" (khac Quận), "Tịnh Biên" (khac Tỉnh), "Xà Phiên" (khac Xã).
const ADMIN_PREFIXES: [string, string][] = [
  ['thành phố', 'thanh pho'],
  ['tỉnh', 'tinh'],
  ['phường', 'phuong'],
  ['xã', 'xa'],
  ['đặc khu', 'dac khu'],
  ['quận', 'quan'],
  ['huyện', 'huyen'],
  ['thị xã', 'thi xa'],
  ['thị trấn', 'thi tran'],
  ['tp', 'tp']
]

// Chu thuong, NFC, bo dau cau, gom khoang trang; van giu dau
const lowerKeepAccents = (s: string): string =>
  s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const isAscii = (s: string) => foldVietnamese(s) === s

// sure = chac la tien to (khop dang co dau, hoac ca chuoi khong dau nen khong phan
// biet duoc); asciiHit = khop dang khong dau (co the la ten that hoac go khong dau)
const splitPrefix = (s: string) => {
  const text = lowerKeepAccents(s)
  const allAscii = isAscii(text)
  for (const [accented, ascii] of ADMIN_PREFIXES) {
    for (const form of accented === ascii ? [accented] : [accented, ascii]) {
      if (text.length > form.length + 1 && text.startsWith(`${form} `)) {
        const rest = text.slice(form.length + 1)
        const exactAccent = form === accented
        return { text, rest, sure: exactAccent || allAscii, asciiHit: !exactAccent || accented === ascii }
      }
    }
  }
  return { text, rest: null as string | null, sure: false, asciiHit: false }
}

// Khoa chinh: bo dau, bo tien to chi khi chac la tien to. "Thành phố Hà Nội" -> "ha noi"
export const foldAdminName = (s: string): string => {
  const { text, rest, sure } = splitPrefix(s)
  return foldVietnamese(sure && rest ? rest : text)
}

// Moi khoa co the cua mot ten (them dang con/bo tien to khi mo ho)
export const adminNameKeys = (s: string): string[] => {
  const { text, rest, asciiHit } = splitPrefix(s)
  const keys = new Set([foldAdminName(s)])
  if (asciiHit && rest) {
    keys.add(foldVietnamese(rest))
    keys.add(foldVietnamese(text))
  }
  keys.delete('')
  return [...keys]
}

// Khoa giu dau (bo tien to khi chac): tach "Xã Thanh An" voi "Xã Thạnh An"
export const accentedAdminName = (s: string): string => {
  const { text, rest, sure } = splitPrefix(s)
  return sure && rest ? rest : text
}

export const isUnaccented = (s: string): boolean => isAscii(lowerKeepAccents(s))
