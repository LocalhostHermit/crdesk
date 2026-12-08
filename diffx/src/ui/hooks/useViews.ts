import { useQuery } from '@tanstack/react-query'

export interface View {
  label: string
  href: string
  current: boolean
  comments?: boolean
}

async function fetchViews(): Promise<View[] | null> {
  const res = await fetch('api/views')
  if (!res.ok) return null
  return res.json()
}

export function useViews(): View[] | null {
  const { data = null } = useQuery({ queryKey: ['views'], queryFn: fetchViews, refetchInterval: 15000 })
  return data
}
