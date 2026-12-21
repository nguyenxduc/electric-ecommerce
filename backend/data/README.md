# Dữ liệu tĩnh

## `vn-admin-units.json`

Danh mục đơn vị hành chính Việt Nam 2 cấp (tỉnh/thành phố → phường/xã/đặc khu)
áp dụng từ 01/07/2025: 34 tỉnh/thành, 3321 phường/xã. Dùng bởi
`services/location.service.js` và API `/api/locations`.

- Nguồn: [thanglequoc/vietnamese-provinces-database](https://github.com/thanglequoc/vietnamese-provinces-database),
  file `json/vn_only_simplified_json_generated_data_vn_units_minified.json`
  (nhánh `master`, commit `8b78ba5118715e1fa81769286724db79346abf52`, tải ngày 2026-12-17).
- Giấy phép: MIT (Copyright (c) thanglequoc).
- Định dạng: mảng `[{ code, name, wards: [{ code, name }] }]`, mỗi tỉnh một dòng.
  `code` là mã đơn vị hành chính của Tổng cục Thống kê (tỉnh 2 chữ số, phường 5 chữ số).

Build lại (cần mạng):

```bash
cd backend && node scripts/build-vn-admin-units.mjs   # in: 34 tinh, 3321 phuong/xa
```

Sau khi build lại, chạy `tests/61-locations.test.mjs` và sửa fixture nếu số liệu nguồn đổi.
