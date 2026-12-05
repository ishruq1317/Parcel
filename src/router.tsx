import { lazy } from 'react'
import { createBrowserRouter, Navigate } from 'react-router'
import { Layout, LocaleGate, RequireAuth } from '@/components/layout/Layout'
import { detectLocale } from '@/lib/i18n'
import Login from '@/pages/auth/Login'
import Landing from '@/pages/Landing'
import { ErrorPage, NotFound } from '@/pages/Status'

// Everything except the landing and login pages is split out, so first paint stays small
// and pages without a map never download the map bundle.
const Signup = lazy(() => import('@/pages/auth/Signup'))
const recover = () => import('@/pages/auth/Recover')
const ForgotPassword = lazy(() => recover().then((m) => ({ default: m.ForgotPassword })))
const ResetPassword = lazy(() => recover().then((m) => ({ default: m.ResetPassword })))
const VerifyEmail = lazy(() => recover().then((m) => ({ default: m.VerifyEmail })))
const AppHome = lazy(() => import('@/pages/app/Home'))
const ListingWizard = lazy(() => import('@/pages/app/ListingWizard'))
const Legal = lazy(() => import('@/pages/Legal'))
const Search = lazy(() => import('@/pages/Search'))
const Plot = lazy(() => import('@/pages/Plot'))

export const router = createBrowserRouter(
  [
    { path: '/', element: <Navigate to={`/${detectLocale()}`} replace />, errorElement: <ErrorPage /> },
    {
      path: '/:locale',
      element: <LocaleGate />,
      errorElement: <ErrorPage />,
      children: [
        { path: 'login', element: <Login /> },
        { path: 'signup', element: <Signup /> },
        { path: 'forgot-password', element: <ForgotPassword /> },
        { path: 'reset-password', element: <ResetPassword /> },
        { path: 'verify-email', element: <VerifyEmail /> },
        {
          element: <Layout />,
          children: [
            { index: true, element: <Landing /> },
            { path: 'search', element: <Search /> },
            { path: 'plot/:id', element: <Plot /> },
            ...(['privacy', 'cookies', 'terms', 'imprint'] as const).map((doc) => ({ path: doc, element: <Legal doc={doc} /> })),
            {
              path: 'app',
              element: <RequireAuth />,
              children: [
                { index: true, element: <AppHome /> },
                { element: <RequireAuth roles={['seller']} />, children: [{ path: 'listings/:id', element: <ListingWizard /> }] },
              ],
            },
            { path: '*', element: <NotFound /> },
          ],
        },
      ],
    },
  ],
  { basename: import.meta.env.BASE_URL.replace(/\/$/, '') || undefined },
)
