import { useQuery } from '@tanstack/react-query'
import { getProvinces, getWards } from '../services/locationService'

// Danh muc hanh chinh gan nhu khong doi: tai mot lan moi phien
export const useProvinces = () =>
  useQuery({ queryKey: ['locations', 'provinces'], queryFn: getProvinces, staleTime: Infinity })

export const useWards = (provinceCode: string | null) =>
  useQuery({
    queryKey: ['locations', 'wards', provinceCode],
    queryFn: () => getWards(provinceCode as string),
    enabled: !!provinceCode,
    staleTime: Infinity
  })
