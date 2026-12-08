import { useQuery } from '@tanstack/react-query'

// The page's description, if the server provides one (the review hub does; plain diffx doesn't).
async function fetchDescription(): Promise<string | null> {
  const res = await fetch('api/description')
  if (!res.ok) return null
  return res.text()
}

export function useDescription(): string | null {
  const { data = null } = useQuery({ queryKey: ['description'], queryFn: fetchDescription, refetchInterval: 15000 })
  return data
}
