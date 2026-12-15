import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react'

/**
 * One sound switch for every trailer. Starts muted: browsers only autoplay muted video, and unmuting needs a tap
 * (frontend-stack research §4). The active player registers a controller so `toggle()` can unmute *synchronously
 * inside the tap handler*, which iOS requires; a React effect would run after the gesture and be refused.
 */

type Controller = (muted: boolean) => void

interface SoundValue {
  muted: boolean
  toggle: () => void
  /** Players report when the browser forced them back to muted (e.g. iOS refused sound). */
  forceMuted: () => void
  register: (controller: Controller) => () => void
}

const SoundContext = createContext<SoundValue>({
  muted: true,
  toggle: () => {},
  forceMuted: () => {},
  register: () => () => {},
})

export function SoundProvider(props: { children: ReactNode }) {
  const [muted, setMuted] = useState(true)
  const mutedRef = useRef(true)
  const controller = useRef<Controller | null>(null)

  const toggle = useCallback(() => {
    const next = !mutedRef.current
    mutedRef.current = next
    controller.current?.(next) // synchronous, still inside the tap
    setMuted(next)
  }, [])

  const register = useCallback((next: Controller) => {
    controller.current = next
    return () => {
      if (controller.current === next) controller.current = null
    }
  }, [])

  const forceMuted = useCallback(() => {
    mutedRef.current = true
    setMuted(true)
  }, [])
  const value = useMemo(
    () => ({ muted, toggle, forceMuted, register }),
    [muted, toggle, forceMuted, register],
  )
  return <SoundContext.Provider value={value}>{props.children}</SoundContext.Provider>
}

export function useSound(): SoundValue {
  return useContext(SoundContext)
}
