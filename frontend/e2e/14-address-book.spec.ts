import { expect, test, type Page } from '@playwright/test'
import { API, clearCart, loginAs, pickAdminUnit } from './helpers'

// Xoa het so dia chi qua API de test lap lai duoc va khong anh huong spec khac (08 dung john)
const wipeAddresses = async (page: Page, headers: Record<string, string>) => {
  const list = (await (await page.request.get(`${API}/addresses`, { headers })).json()).data as { id: number }[]
  for (const a of list) await page.request.delete(`${API}/addresses/${a.id}`, { headers })
}

type NewAddress = { name: string; phone: string; province: string; ward: string; wardQuery?: string; street: string }
const addAddress = async (page: Page, a: NewAddress) => {
  await page.getByRole('button', { name: 'Add new address' }).click()
  const dialog = page.getByRole('dialog', { name: 'New address' })
  await dialog.getByLabel('Receiver name').fill(a.name)
  await dialog.getByLabel('Phone number').fill(a.phone)
  await pickAdminUnit(dialog, a)
  await dialog.getByLabel('Street address').fill(a.street)
  await dialog.getByRole('button', { name: 'Save address' }).click()
  await expect(dialog).toBeHidden()
}

test('buyer: address book + checkout prefills the default address', async ({ page }) => {
  const token = await loginAs(page, 'john@example.com')
  const headers = { Authorization: `Bearer ${token}` }
  await wipeAddresses(page, headers)
  await clearCart(page, token)
  try {
    await page.goto('/profile?tab=addresses')
    await expect(page.getByRole('heading', { name: 'My addresses' })).toBeVisible()

    // Validate inline: SDT sai khong gui len server
    await page.getByRole('button', { name: 'Add new address' }).click()
    const dialog = page.getByRole('dialog', { name: 'New address' })
    await dialog.getByLabel('Phone number').fill('123')
    await dialog.getByRole('button', { name: 'Save address' }).click()
    await expect(dialog.getByText('Enter a valid phone number')).toBeVisible()
    await expect(dialog.getByText('Please enter the receiver name')).toBeVisible()
    await expect(dialog.getByText('Please select a province / city')).toBeVisible()

    // Phuong bi khoa toi khi chon tinh; doi tinh thi phuong bi xoa va Save bao thieu phuong
    const ward = dialog.getByRole('combobox', { name: 'Ward / Commune' })
    await expect(ward).toBeDisabled()
    await pickAdminUnit(dialog, { province: 'Thành phố Hồ Chí Minh', ward: 'Phường Bến Thành' })
    await expect(ward).toHaveValue('Phường Bến Thành')
    // Go khong dau van loc duoc; roi o khi chua chon thi tra ve gia tri cu
    await dialog.getByRole('combobox', { name: 'Province / City' }).fill('ha noi')
    await expect(dialog.getByRole('option', { name: 'Thành phố Hà Nội' })).toBeVisible()
    await dialog.getByLabel('Street address').click()
    await expect(dialog.getByRole('combobox', { name: 'Province / City' })).toHaveValue('Thành phố Hồ Chí Minh')
    await expect(ward).toHaveValue('Phường Bến Thành')
    await dialog.getByRole('combobox', { name: 'Province / City' }).fill('ha noi')
    await dialog.getByRole('option', { name: 'Thành phố Hà Nội' }).click()
    await expect(ward).toHaveValue('')
    await dialog.getByRole('button', { name: 'Save address' }).click()
    await expect(dialog.getByText('Please select a ward / commune')).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel' }).click()

    await addAddress(page, {
      name: 'John Home',
      phone: '0912345678',
      province: 'Thành phố Hồ Chí Minh',
      ward: 'Phường Bến Thành',
      wardQuery: 'ben thanh',
      street: '1 Le Loi'
    })
    await addAddress(page, {
      name: 'John Office',
      phone: '0987654321',
      province: 'Thành phố Hà Nội',
      ward: 'Phường Hoàn Kiếm',
      street: '9 Trang Tien'
    })

    const cards = page.getByTestId('address-card')
    await expect(cards).toHaveCount(2)
    // Dia chi dau tien tu thanh mac dinh
    await expect(cards.filter({ hasText: 'John Home' }).getByText('Default', { exact: true })).toBeVisible()

    await cards.filter({ hasText: 'John Office' }).getByRole('button', { name: 'Set as default' }).click()
    await expect(cards.first()).toContainText('John Office')
    await expect(cards.first().getByText('Default', { exact: true })).toBeVisible()
    await expect(page.getByText('Default', { exact: true })).toHaveCount(1)

    // Gio co mot san pham -> checkout dien san dia chi mac dinh
    const p = (await (await page.request.get(`${API}/products?search=MacBook&limit=1`)).json()).products[0]
    const r = await page.request.post(`${API}/cart/add_item/${p.id}`, {
      headers,
      data: { quantity: 1, color: p.available_colors?.[0] ?? null, variant_id: p.variants?.[0]?.id }
    })
    expect(r.ok(), await r.text()).toBeTruthy()

    await page.goto('/checkout')
    const deliver = page.getByTestId('deliver-to')
    await expect(deliver).toContainText('John Office')
    await expect(deliver).toContainText('9 Trang Tien, Phường Hoàn Kiếm, Thành phố Hà Nội')

    // Doi sang dia chi khac qua picker
    await deliver.getByRole('button', { name: 'Change' }).click()
    await page.getByRole('dialog', { name: 'Choose a delivery address' }).getByText('John Home').click()
    await expect(deliver).toContainText('1 Le Loi, Phường Bến Thành, Thành phố Hồ Chí Minh')

    // Edit mo lai cac o nhap tay voi gia tri da dien
    await deliver.getByRole('button', { name: 'Edit' }).click()
    await expect(page.getByPlaceholder('Street, city, district...')).toHaveValue('1 Le Loi')
    await expect(page.getByPlaceholder('Full name')).toHaveValue('John Home')
    await expect(page.getByRole('combobox', { name: 'Province / City' })).toHaveValue('Thành phố Hồ Chí Minh')
    await expect(page.getByRole('combobox', { name: 'Ward / Commune' })).toHaveValue('Phường Bến Thành')
  } finally {
    await wipeAddresses(page, headers)
    await clearCart(page, token)
  }
})

// Dia chi cu (luu truoc khi co ma, chi co ten) mo form sua: khop ten voi danh muc,
// khong khop thi de trong bat chon lai
test('buyer: editing a legacy address without codes matches names to the catalogue', async ({ page }) => {
  const token = await loginAs(page, 'john@example.com')
  const headers = { Authorization: `Bearer ${token}` }
  await wipeAddresses(page, headers)
  try {
    const legacy = { name: 'Legacy', phone: '0912345678', street: '5 Hang Bai' }
    let r = await page.request.post(`${API}/addresses`, {
      headers,
      data: { ...legacy, province: 'Ha Noi', district: 'Hoan Kiem', ward: 'Hoan Kiem' }
    })
    expect(r.ok(), await r.text()).toBeTruthy()
    r = await page.request.post(`${API}/addresses`, {
      headers,
      data: { ...legacy, name: 'Unknown', province: 'Atlantis', ward: 'Nowhere' }
    })
    expect(r.ok(), await r.text()).toBeTruthy()

    await page.goto('/profile?tab=addresses')
    const cards = page.getByTestId('address-card')
    // Hien thi dia chi cu giu nguyen (ca quan)
    await expect(cards.filter({ hasText: 'Legacy' })).toContainText('5 Hang Bai, Hoan Kiem, Hoan Kiem, Ha Noi')

    await cards.filter({ hasText: 'Legacy' }).getByRole('button', { name: 'Edit' }).click()
    let dialog = page.getByRole('dialog', { name: 'Edit address' })
    await expect(dialog.getByRole('combobox', { name: 'Province / City' })).toHaveValue('Thành phố Hà Nội')
    await expect(dialog.getByRole('combobox', { name: 'Ward / Commune' })).toHaveValue('Phường Hoàn Kiếm')
    // Chi doi SDT: ten tinh/phuong thanh ten chuan kem ma, quan cu giu nguyen (khong bi xoa am tham)
    await dialog.getByLabel('Phone number').fill('0987654321')
    await dialog.getByRole('button', { name: 'Save address' }).click()
    await expect(dialog).toBeHidden()
    await expect(cards.filter({ hasText: 'Legacy' })).toContainText('5 Hang Bai, Phường Hoàn Kiếm, Hoan Kiem, Thành phố Hà Nội')
    const saved = (await (await page.request.get(`${API}/addresses`, { headers })).json()).data as Record<string, unknown>[]
    expect(saved.find(x => x.name === 'Legacy')).toMatchObject({ phone: '0987654321', province_code: '01', district: 'Hoan Kiem' })

    await cards.filter({ hasText: 'Unknown' }).getByRole('button', { name: 'Edit' }).click()
    dialog = page.getByRole('dialog', { name: 'Edit address' })
    await expect(dialog.getByRole('combobox', { name: 'Province / City' })).toHaveValue('')
    await dialog.getByRole('button', { name: 'Save address' }).click()
    await expect(dialog.getByText('Please select a province / city')).toBeVisible()
  } finally {
    await wipeAddresses(page, headers)
    await clearCart(page, token)
  }
})

// Hai phuong chi khac dau ("Xã Thanh An" / "Xã Thạnh An" o TP.HCM): ten cu co dau
// phai khop dung phuong do; go khong dau thi mo ho -> de trong bat chon lai
test('buyer: legacy ward names that differ only by accents never resolve to the wrong ward', async ({ page }) => {
  const token = await loginAs(page, 'john@example.com')
  const headers = { Authorization: `Bearer ${token}` }
  await wipeAddresses(page, headers)
  try {
    const base = { phone: '0912345678', street: '7 Nguyen Hue' }
    for (const data of [
      { ...base, name: 'Accented', province: 'Thành phố Hồ Chí Minh', ward: 'Xã Thạnh An' },
      { ...base, name: 'Ambiguous', province: 'Ho Chi Minh', ward: 'thanh an' }
    ]) {
      const r = await page.request.post(`${API}/addresses`, { headers, data })
      expect(r.ok(), await r.text()).toBeTruthy()
    }

    await page.goto('/profile?tab=addresses')
    const cards = page.getByTestId('address-card')
    await cards.filter({ hasText: 'Accented' }).getByRole('button', { name: 'Edit' }).click()
    let dialog = page.getByRole('dialog', { name: 'Edit address' })
    await expect(dialog.getByRole('combobox', { name: 'Province / City' })).toHaveValue('Thành phố Hồ Chí Minh')
    await expect(dialog.getByRole('combobox', { name: 'Ward / Commune' })).toHaveValue('Xã Thạnh An')
    await dialog.getByRole('button', { name: 'Save address' }).click()
    await expect(dialog).toBeHidden()
    const saved = (await (await page.request.get(`${API}/addresses`, { headers })).json()).data as Record<string, unknown>[]
    expect(saved.find(x => x.name === 'Accented')).toMatchObject({ ward: 'Xã Thạnh An', ward_code: '27676' })

    await cards.filter({ hasText: 'Ambiguous' }).getByRole('button', { name: 'Edit' }).click()
    dialog = page.getByRole('dialog', { name: 'Edit address' })
    await expect(dialog.getByRole('combobox', { name: 'Province / City' })).toHaveValue('Thành phố Hồ Chí Minh')
    const ward = dialog.getByRole('combobox', { name: 'Ward / Commune' })
    await expect(ward).toBeEnabled()
    await expect(ward).toHaveValue('')
    await dialog.getByRole('button', { name: 'Save address' }).click()
    await expect(dialog.getByText('Please select a ward / commune')).toBeVisible()
  } finally {
    await wipeAddresses(page, headers)
  }
})
