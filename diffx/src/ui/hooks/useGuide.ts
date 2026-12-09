import { useQuery } from '@tanstack/react-query'

async function fetchGuide(): Promise<string | null> {
  const res = await fetch('api/guide')
  if (!res.ok) return null
  return res.text()
}

export function useGuide(): string | null {
  const { data = null } = useQuery({ queryKey: ['guide'], queryFn: fetchGuide, refetchInterval: 15000 })
  return data
}
