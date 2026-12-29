import { useSyncExternalStore } from 'react'

// Two places in the app: the timesheet (/) and sprint poker (/poker, /poker/<room>).
const EVENT = 'stint:navigate'
const subscribe = (f) => {
  window.addEventListener('popstate', f)
  window.addEventListener(EVENT, f)
  return () => {
    window.removeEventListener('popstate', f)
    window.removeEventListener(EVENT, f)
  }
}
export const usePath = () => useSyncExternalStore(subscribe, () => location.pathname)

/** Goes to [path], keeping demo mode on. */
export function navigate(path, { replace = false } = {}) {
  const demo = new URLSearchParams(location.search).has('demo') ? '?demo' : ''
  history[replace ? 'replaceState' : 'pushState'](null, '', path + demo)
  window.dispatchEvent(new Event(EVENT))
}
