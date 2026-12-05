import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router/dom'
import './index.css'
import './lib/i18n'
import { Toaster } from '@/components/ui/sonner'
import { AuthProvider } from './lib/auth'
import { initConsent } from './lib/consent'
import { applyTheme } from './lib/theme'
import { router } from './router'

applyTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={null}>
      <AuthProvider>
        <RouterProvider router={router} />
        <Toaster position="bottom-right" />
      </AuthProvider>
    </Suspense>
  </StrictMode>,
)

void initConsent()
