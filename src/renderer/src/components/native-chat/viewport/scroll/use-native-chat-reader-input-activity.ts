import { useCallback, useEffect, useRef, type RefObject } from 'react'
import {
  distanceFromBottom,
  geometryOf,
  hasMeasurableViewport,
  isNearBottom,
  NATIVE_CHAT_FOLLOW_REARM_PX,
  type ScrollGeometry
} from './native-chat-autoscroll'

const READER_INPUT_WINDOW_MS = 250

/** Tracks active pointer/touch holds, recent keyboard/focus/forwarded input, and release re-arming. */
export function useNativeChatReaderInputActivity({
  scrollRef,
  isVisibleRef,
  followingRef,
  previousDistanceFromEndRef,
  isAlignPending,
  syncScrollState,
  onReturnToEnd
}: {
  scrollRef: RefObject<HTMLDivElement | null>
  isVisibleRef: RefObject<boolean>
  followingRef: RefObject<boolean>
  previousDistanceFromEndRef: RefObject<number>
  isAlignPending: () => boolean
  syncScrollState: () => ScrollGeometry | null
  onReturnToEnd?: () => void
}): {
  hasReaderInput: () => boolean
  noteReaderInput: () => void
  setLastScrollProgrammatic: (programmatic: boolean) => void
  clearReaderInput: () => void
} {
  const pointerHeldRef = useRef(false)
  const touchHeldRef = useRef(false)
  const recentInputAtRef = useRef(0)
  const lastScrollProgrammaticRef = useRef(false)

  const clearReaderInput = useCallback(() => {
    pointerHeldRef.current = false
    touchHeldRef.current = false
    recentInputAtRef.current = 0
    lastScrollProgrammaticRef.current = false
  }, [])

  const noteReaderInput = useCallback(() => {
    recentInputAtRef.current = performance.now()
  }, [])

  const setLastScrollProgrammatic = useCallback((programmatic: boolean) => {
    lastScrollProgrammaticRef.current = programmatic
  }, [])

  const hasReaderInput = useCallback((): boolean => {
    if (pointerHeldRef.current || touchHeldRef.current) {
      return true
    }
    return (
      recentInputAtRef.current > 0 &&
      performance.now() - recentInputAtRef.current <= READER_INPUT_WINDOW_MS
    )
  }, [])

  useEffect(() => {
    const element = scrollRef.current
    if (!element) {
      return
    }
    const endHold = (held: RefObject<boolean>, stamp: boolean): void => {
      if (!held.current) {
        return
      }
      held.current = false
      if (stamp) {
        recentInputAtRef.current = performance.now()
      }
      if (pointerHeldRef.current || touchHeldRef.current) {
        return
      }
      if (
        !isVisibleRef.current ||
        !hasMeasurableViewport(element) ||
        followingRef.current ||
        lastScrollProgrammaticRef.current ||
        isAlignPending()
      ) {
        return
      }
      const geometry = geometryOf(element)
      if (!isNearBottom(geometry, NATIVE_CHAT_FOLLOW_REARM_PX)) {
        return
      }
      followingRef.current = true
      previousDistanceFromEndRef.current = distanceFromBottom(geometry)
      syncScrollState()
      onReturnToEnd?.()
    }
    const onPointerDown = (): void => {
      pointerHeldRef.current = true
    }
    const onPointerUp = (): void => {
      endHold(pointerHeldRef, true)
    }
    const onPointerCancel = (): void => {
      endHold(pointerHeldRef, true)
    }
    const onTouchStartOrMove = (): void => {
      touchHeldRef.current = true
      recentInputAtRef.current = performance.now()
    }
    const onTouchEnd = (): void => {
      endHold(touchHeldRef, true)
    }
    const onWindowBlur = (): void => {
      endHold(pointerHeldRef, false)
      endHold(touchHeldRef, false)
    }
    const onKeyDown = (): void => {
      recentInputAtRef.current = performance.now()
    }
    const onFocusIn = (event: FocusEvent): void => {
      if (!pointerHeldRef.current && event.target !== element) {
        recentInputAtRef.current = performance.now()
      }
    }
    element.addEventListener('pointerdown', onPointerDown, { passive: true })
    element.addEventListener('touchstart', onTouchStartOrMove, { passive: true })
    element.addEventListener('touchmove', onTouchStartOrMove, { passive: true })
    element.addEventListener('keydown', onKeyDown, { passive: true })
    element.addEventListener('focusin', onFocusIn, { passive: true })
    window.addEventListener('pointerup', onPointerUp, { passive: true })
    window.addEventListener('pointercancel', onPointerCancel, { passive: true })
    window.addEventListener('touchend', onTouchEnd, { passive: true })
    window.addEventListener('touchcancel', onTouchEnd, { passive: true })
    window.addEventListener('blur', onWindowBlur, { passive: true })
    return () => {
      element.removeEventListener('pointerdown', onPointerDown)
      element.removeEventListener('touchstart', onTouchStartOrMove)
      element.removeEventListener('touchmove', onTouchStartOrMove)
      element.removeEventListener('keydown', onKeyDown)
      element.removeEventListener('focusin', onFocusIn)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerCancel)
      window.removeEventListener('touchend', onTouchEnd)
      window.removeEventListener('touchcancel', onTouchEnd)
      window.removeEventListener('blur', onWindowBlur)
    }
  }, [
    followingRef,
    isAlignPending,
    isVisibleRef,
    onReturnToEnd,
    previousDistanceFromEndRef,
    scrollRef,
    syncScrollState
  ])

  return {
    hasReaderInput,
    noteReaderInput,
    setLastScrollProgrammatic,
    clearReaderInput
  }
}
