import { expect, test } from '@playwright/test'
import { API, loginAs, pickAdminUnit } from './helpers'

type MyShop = {
  description: string | null
  pickup_province: string | null
  pickup_province_code: string | null
  pickup_district: string | null
  pickup_ward: string | null
  pickup_ward_code: string | null
  pickup_address: string | null
}

// Shop Profile cua seller: diem lay hang cu (ten khong khop danh muc) khong chan
// luu cac thong tin khac; chi khi seller tu chon tinh/phuong moi bat buoc du ca hai.
test('seller: shop profile saves without re-picking a legacy pickup, picker saves codes', async ({ page }) => {
  const token = await loginAs(page, 'seller1@example.com')
  const headers = { Authorization: `Bearer ${token}` }
  const getShop = async (): Promise<MyShop> =>
    (await (await page.request.get(`${API}/shops/me`, { headers })).json()).data
  const original = await getShop()

  try {
    // Dia chi lay hang cu: chi co ten, khong co trong danh muc -> ma null
    const r = await page.request.patch(`${API}/shops/me`, {
      headers,
      data: { pickup_province: 'Atlantis', pickup_ward: 'Nowhere' }
    })
    expect(r.ok(), await r.text()).toBeTruthy()
    expect((await getShop()).pickup_province_code).toBeNull()

    await page.goto('/seller/shop')
    const province = page.getByRole('combobox', { name: 'Province / City' })
    await expect(province).toHaveValue('')

    // (1) Doi mo ta, khong dong vao tinh/phuong -> luu duoc, diem lay hang giu nguyen
    const desc = `Pickup e2e ${Date.now()}`
    await page.locator('textarea').fill(desc)
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByText('Shop profile updated')).toBeVisible()
    let shop = await getShop()
    expect(shop.description).toBe(desc)
    expect(shop).toMatchObject({ pickup_province: 'Atlantis', pickup_ward: 'Nowhere', pickup_province_code: null })

    // (3) Chon tinh ma chua chon phuong -> chan luu, bao Required
    await province.fill('ho chi minh')
    await page.getByRole('option', { name: 'Thành phố Hồ Chí Minh' }).click()
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByText('Required', { exact: true })).toBeVisible()
    expect((await getShop()).pickup_province).toBe('Atlantis')

    // (2) Chon du tinh + phuong -> luu ten chuan kem ma
    await pickAdminUnit(page, { province: 'Thành phố Hồ Chí Minh', ward: 'Phường Bến Thành' })
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect.poll(async () => (await getShop()).pickup_ward_code).toBe('26743')
    shop = await getShop()
    expect(shop).toMatchObject({
      pickup_province: 'Thành phố Hồ Chí Minh',
      pickup_province_code: '79',
      pickup_ward: 'Phường Bến Thành',
      pickup_district: null
    })
  } finally {
    // Tra lai diem lay hang + mo ta seed cho cac spec khac
    await page.request.patch(`${API}/shops/me`, {
      headers,
      data: {
        description: original.description ?? '',
        pickup_province: original.pickup_province ?? '',
        pickup_province_code: original.pickup_province_code,
        pickup_ward: original.pickup_ward ?? '',
        pickup_ward_code: original.pickup_ward_code,
        pickup_district: original.pickup_district ?? '',
        pickup_address: original.pickup_address ?? ''
      }
    })
  }
})
