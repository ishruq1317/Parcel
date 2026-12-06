import { lazy } from 'react'
import { useAuth } from '@/lib/auth'

// Each role has its own home, downloaded only by the people who use it.
const Listings = lazy(() => import('./Listings'))
const Review = lazy(() => import('./Review'))
const BuyerHome = lazy(() => import('./Buyer').then((m) => ({ default: m.BuyerHome })))

export default function AppHome() {
  const { profile } = useAuth()
  if (profile?.role === 'seller') return <Listings />
  if (profile?.role === 'admin') return <Review />
  return <BuyerHome />
}
