import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Home } from './Home'
import '../ui/styles/global.css'
import './home.css'
import { applyTheme } from '../ui/theme'

applyTheme()
window.addEventListener('load', () => applyTheme())

const queryClient = new QueryClient()

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <Home />
  </QueryClientProvider>,
)
