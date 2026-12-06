import { startTransition, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router/dom'
import './lib/zod'
import './index.css'
import './lib/i18n'
import { Toaster } from '@/components/ui/sonner'
import { AuthProvider } from './lib/auth'
import { initConsent } from './lib/consent'
import { applyTheme } from './lib/theme'
import { router } from './router'

applyTheme()

// As a transition, the first render is done in small steps and the browser stays responsive;
// the page shell from index.html is on screen until it is ready.
startTransition(() =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Suspense fallback={null}>
        <AuthProvider>
          <RouterProvider router={router} />
          <Toaster position="bottom-right" />
        </AuthProvider>
      </Suspense>
    </StrictMode>,
  ),
)

void initConsent()
