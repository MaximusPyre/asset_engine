import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router-dom'
import { router } from '@/app/router'
import { ProProvider } from '@/features/pro/ProContext'
import './index.css'

// Dev-only: expose sample-data seeders for local testing & store screenshots.
if (import.meta.env.DEV) {
  void import('@/dev/seed').then((m) => {
    ;(window as unknown as Record<string, unknown>).seedManticore = m.seedSampleData
    ;(window as unknown as Record<string, unknown>).clearManticore = m.clearSampleData
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ProProvider>
      <RouterProvider router={router} />
    </ProProvider>
  </StrictMode>,
)
