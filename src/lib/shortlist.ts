import { useEffect, useSyncExternalStore } from 'react'
import { favouriteIds, setFavourite } from './api'
import { useAuth } from './auth'
import { MAX_COMPARE } from './geo'

// The signed-in person's favourites and the plots picked for comparison, shared by every card and page.

let owner: string | undefined
let favourites: ReadonlySet<string> = new Set()
let compare: readonly string[] = []
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((listener) => listener())
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export function useFavourites() {
  const userId = useAuth().session?.user.id
  useEffect(() => {
    if (owner === userId) return
    owner = userId
    favourites = new Set()
    emit()
    if (userId)
      void favouriteIds().then(
        (ids) => {
          if (owner !== userId) return
          favourites = new Set(ids)
          emit()
        },
        () => {},
      )
  }, [userId])
  const ids = useSyncExternalStore(subscribe, () => favourites)
  return {
    has: (id: string) => ids.has(id),
    /** Shows the change at once and takes it back if saving fails. Resolves to the new state. */
    async toggle(id: string) {
      const on = !favourites.has(id)
      const show = (value: boolean) => {
        const next = new Set(favourites)
        if (value) next.add(id)
        else next.delete(id)
        favourites = next
        emit()
      }
      show(on)
      try {
        await setFavourite(id, on)
      } catch (error) {
        show(!on)
        throw error
      }
      return on
    },
  }
}

// shortcut: the comparison lives in memory until the compare page is opened (its URL then holds it); store it if it should survive a reload.
export function useCompare() {
  const ids = useSyncExternalStore(subscribe, () => compare)
  return {
    ids,
    /** Adds or removes a plot. False when the comparison is already full. */
    toggle(id: string) {
      if (!compare.includes(id) && compare.length >= MAX_COMPARE) return false
      compare = compare.includes(id) ? compare.filter((other) => other !== id) : [...compare, id]
      emit()
      return true
    },
  }
}
export function setCompare(ids: string[]) {
  if (ids.join() === compare.join()) return
  compare = ids.slice(0, MAX_COMPARE)
  emit()
}
