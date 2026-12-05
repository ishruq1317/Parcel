import { Bookmark, Heart, Inbox, KanbanSquare, LayoutDashboard, Map, ShieldCheck, type LucideIcon } from 'lucide-react'
import type { Role } from '@/lib/auth'

export interface NavLink {
  to: string
  /** i18n key */
  label: string
  icon?: LucideIcon
}

const search: NavLink = { to: '/search', label: 'nav.search', icon: Map }

/** The header and the command palette share one list per role. */
export function navFor(role: Role | undefined): NavLink[] {
  switch (role) {
    case 'buyer':
      return [
        search,
        { to: '/app/favourites', label: 'nav.favourites', icon: Heart },
        { to: '/app/saved-searches', label: 'nav.savedSearches', icon: Bookmark },
        { to: '/app/enquiries', label: 'nav.enquiries', icon: Inbox },
      ]
    case 'seller':
      return [
        { to: '/app', label: 'nav.listings', icon: LayoutDashboard },
        { to: '/app/pipeline', label: 'nav.pipeline', icon: KanbanSquare },
        search,
      ]
    case 'admin':
      return [{ to: '/app', label: 'nav.review', icon: ShieldCheck }, search]
    default:
      return [search, { to: '/how-it-works', label: 'nav.how' }, { to: '/pricing', label: 'nav.pricing' }, { to: '/faq', label: 'nav.faq' }]
  }
}
