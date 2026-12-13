import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { WorkerPoolContextProvider } from '@pierre/diffs/react'
import DiffsWorker from '@pierre/diffs/worker/worker.js?worker'
import { App } from './App'
import './styles/global.css'
import './styles/narrow.css'
import { applyTheme, DIFF_THEME } from './theme'

applyTheme()
window.addEventListener('load', () => applyTheme())

const queryClient = new QueryClient()

// Syntax highlighting runs in these workers, not on the page's main thread: on a large CR it
// took seconds, and the page couldn't scroll or respond until it finished. One core is left
// for the page itself.
const poolSize = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1))

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <WorkerPoolContextProvider
      poolOptions={{ workerFactory: () => new DiffsWorker(), poolSize }}
      highlighterOptions={{ theme: DIFF_THEME }}
    >
      <App />
    </WorkerPoolContextProvider>
  </QueryClientProvider>,
)
