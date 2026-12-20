import axiosClient from '../../lib/axios'

// Don vi hanh chinh 2 cap (34 tinh -> phuong/xa); code la ma chuan dung de bao phi GHN
export type AdminUnit = { code: string; name: string }

type List = { success: boolean; data: AdminUnit[] }

export const getProvinces = async (): Promise<AdminUnit[]> =>
  (await axiosClient.get<List>('/locations/provinces')).data.data

export const getWards = async (provinceCode: string): Promise<AdminUnit[]> =>
  (await axiosClient.get<List>(`/locations/provinces/${encodeURIComponent(provinceCode)}/wards`)).data.data
