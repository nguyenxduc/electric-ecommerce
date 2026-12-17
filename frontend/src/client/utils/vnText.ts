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

// Tien to hanh chinh (sau khi fold) - bo di khi so ten cu voi danh muc
const ADMIN_PREFIX = /^(thanh pho|tinh|tp\.?|phuong|xa|dac khu|quan|huyen|thi xa|thi tran)\s+/

// Ten don vi hanh chinh da fold va bo tien to: "Thành phố Hà Nội" -> "ha noi"
export const foldAdminName = (s: string): string => foldVietnamese(s).replace(ADMIN_PREFIX, '')
