import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router-dom'
import { router } from '@/app/router'
import { ProProvider } from '@/features/pro/ProContext'
import { AccountProvider } from '@/features/account/AccountContext'
import { initSafeAreaInsets } from '@/lib/safeArea'
import { initOta } from '@/features/ota/initOta'
import './index.css'

initSafeAreaInsets()
void initOta()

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
      <AccountProvider>
        <RouterProvider router={router} />
      </AccountProvider>
    </ProProvider>
  </StrictMode>,
)
