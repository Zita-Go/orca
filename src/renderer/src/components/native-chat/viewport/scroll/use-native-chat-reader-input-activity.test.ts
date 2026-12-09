// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react'
import type { KeyboardEvent, PointerEvent, TouchEvent, UIEvent, WheelEvent } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { createProgrammaticScrollMarks } from '../../../../lib/list-interaction/virtualized-scrolling/programmatic-scroll-marks'
import { nativeChatReaderScrollInputHandlers } from './native-chat-reader-scroll-input'
import { useNativeChatTranscriptScroll } from './use-native-chat-transcript-scroll'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

type Harness = {
  scroller: HTMLDivElement
  scroll: () => ReturnType<typeof useNativeChatTranscriptScroll>
  handlers: ReturnType<typeof nativeChatReaderScrollInputHandlers>
  pins: () => number
  returns: () => number
  moveTo: (distance: number) => void
  scrollEvent: () => void
  queuedMark: (distance: number) => void
  pendingApplication: (geometry: {
    scrollTop: number
    scrollHeight: number
    clientHeight: number
  }) => void
  setScrollHeight: (value: number) => void
  grow: (delta: number) => void
  frames: (count?: number) => void
  advance: (ms: number) => void
  pointerDown: (clientX: number) => void
  pointerUp: () => void
  touchDragStart: () => void
  touchEnd: () => void
  wheel: (deltaY: number) => void
  keyDown: (key: string) => void
  scrollEnd: () => void
  cleanup: () => void
}

function createHarness(): Harness {
  let now = 1000
  vi.spyOn(performance, 'now').mockImplementation(() => now)

  let nextFrameId = 0
  const rafCallbacks = new Map<number, FrameRequestCallback>()
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
    const id = ++nextFrameId
    rafCallbacks.set(id, fn)
    return id
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    rafCallbacks.delete(id)
  })

  const resizeCallbacks: (() => void)[] = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resizeCallbacks.push(callback)
      }
      observe() {}
      disconnect() {}
    }
  )

  const scroller = document.createElement('div')
  const content = document.createElement('div')
  let scrollHeight = 3000
  Object.defineProperties(scroller, {
    clientHeight: { value: 500, configurable: true },
    scrollHeight: {
      get: () => scrollHeight,
      set: (value: number) => {
        scrollHeight = value
      },
      configurable: true
    },
    scrollTop: { value: 2500, writable: true, configurable: true },
    offsetWidth: { value: 700, configurable: true },
    clientWidth: { value: 676, configurable: true }
  })
  scroller.getBoundingClientRect = () => new DOMRect(0, 0, 700, 500)
  document.body.appendChild(scroller)

  const marks = createProgrammaticScrollMarks()
  const onReturnToEnd = vi.fn()
  let pendingGeometry: { scrollTop: number; scrollHeight: number; clientHeight: number } | null =
    null
  const writeOffset = (offset: number) => {
    const target = Math.max(0, Math.min(offset, scroller.scrollHeight - scroller.clientHeight))
    if (scroller.scrollTop !== target) {
      scroller.scrollTop = target
      marks.mark(target)
    }
  }
  const scrollToEnd = vi.fn(() => {
    writeOffset(scroller.scrollHeight)
  })

  const scrollRef = { current: scroller }
  const contentRef = { current: content }
  const alignToViewportTop = () => {}
  const isAlignPending = () => false
  const restoreScrollOffset = (offset: number) => {
    scroller.scrollTop = offset
  }
  const consumeProgrammaticScroll = (event: Event) =>
    marks.consume(event, scroller.scrollTop, scroller.scrollHeight - scroller.clientHeight)
  const takePendingApplicationGeometry = () => {
    const pending = pendingGeometry
    pendingGeometry = null
    return pending
  }
  const reconcileReaderScroll = () => {}

  const { result, unmount } = renderHook(() =>
    useNativeChatTranscriptScroll({
      scrollRef,
      contentRef,
      itemCount: 20,
      isWorking: false,
      showsTailRow: false,
      isVisible: true,
      alignToViewportTop,
      isAlignPending,
      scrollToEnd,
      restoreScrollOffset,
      consumeProgrammaticScroll,
      takePendingApplicationGeometry,
      reconcileReaderScroll,
      onReturnToEnd,
      transcriptKey: 'chat-reader-input'
    })
  )

  scrollToEnd.mockClear()
  onReturnToEnd.mockClear()

  const handlers = nativeChatReaderScrollInputHandlers({
    onReaderScroll: () => result.current.recordReaderScroll(),
    onLeaveEnd: () => result.current.readerLeavesEnd(),
    onScrollGesture: (gesture) => result.current.forwardedGesture(gesture)
  })

  const scrollEvent = () => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: minimal UIEvent wrapper for scroll handler tests.
    result.current.onScroll({
      nativeEvent: new Event('scroll')
    } as unknown as UIEvent<HTMLDivElement>)
  }

  const moveTo = (distance: number) => {
    scroller.scrollTop = scroller.scrollHeight - scroller.clientHeight - distance
    scrollEvent()
  }

  return {
    scroller,
    scroll: () => result.current,
    handlers,
    pins: () => scrollToEnd.mock.calls.length,
    returns: () => onReturnToEnd.mock.calls.length,
    moveTo,
    scrollEvent,
    queuedMark: (distance: number) => {
      writeOffset(scroller.scrollHeight - scroller.clientHeight - distance)
    },
    pendingApplication: (geometry) => {
      pendingGeometry = geometry
    },
    setScrollHeight: (value: number) => {
      scrollHeight = value
    },
    grow: (delta: number) => {
      scrollHeight += delta
      for (const callback of resizeCallbacks) {
        callback()
      }
    },
    frames: (count = 2) => {
      for (let i = 0; i < count; i++) {
        now += 16
        const batch = [...rafCallbacks.values()]
        rafCallbacks.clear()
        for (const callback of batch) {
          callback(now)
        }
      }
    },
    advance: (ms: number) => {
      now += ms
    },
    pointerDown: (clientX: number) => {
      scroller.dispatchEvent(new Event('pointerdown'))
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: minimal synthetic PointerEvent for scroll input handler tests.
      const event = {
        currentTarget: scroller,
        target: scroller,
        clientX
      } as unknown as PointerEvent<HTMLDivElement>
      handlers.onPointerDown?.(event)
    },
    pointerUp: () => {
      window.dispatchEvent(new Event('pointerup'))
    },
    touchDragStart: () => {
      scroller.dispatchEvent(new Event('pointerdown'))
      scroller.dispatchEvent(new Event('touchstart'))
      window.dispatchEvent(new Event('pointercancel'))
      scroller.dispatchEvent(new Event('touchmove'))
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: minimal synthetic TouchEvent for scroll input handler tests.
      const event = {
        currentTarget: scroller,
        target: scroller
      } as unknown as TouchEvent<HTMLDivElement>
      handlers.onTouchMove?.(event)
    },
    touchEnd: () => {
      window.dispatchEvent(new Event('touchend'))
    },
    wheel: (deltaY: number) => {
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: minimal synthetic WheelEvent for scroll input handler tests.
      const event = {
        currentTarget: scroller,
        target: scroller,
        deltaY,
        ctrlKey: false
      } as unknown as WheelEvent<HTMLDivElement>
      handlers.onWheel?.(event)
    },
    keyDown: (key: string) => {
      scroller.dispatchEvent(new Event('keydown'))
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: minimal synthetic KeyboardEvent for scroll input handler tests.
      const event = {
        currentTarget: scroller,
        target: scroller,
        key,
        shiftKey: false,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        defaultPrevented: false,
        nativeEvent: { isComposing: false }
      } as unknown as KeyboardEvent<HTMLDivElement>
      handlers.onKeyDown?.(event)
    },
    scrollEnd: () => {
      scroller.dispatchEvent(new Event('scrollend'))
    },
    cleanup: () => {
      unmount()
      scroller.remove()
    }
  }
}

// Why: follow-end must not snap back on reader touch momentum, small wheel/key/scrollbar/selection
// moves, or forwarded visual scrolls, while zero-input drift returns to the end and release/downward
// return re-arms follow-end.
it.each<{
  name: string
  run: (h: Harness) => void
  following: boolean
  pins: number
}>([
  {
    name: 'touch drag up 20, touchend, +260ms, momentum to d = 30',
    run: (h) => {
      h.touchDragStart()
      h.moveTo(20)
      h.touchEnd()
      h.frames()
      h.advance(260)
      h.moveTo(30)
      h.frames()
    },
    following: false,
    pins: 0
  },
  {
    name: 'touch drag up 20, touchend, +260ms, momentum to d = 50',
    run: (h) => {
      h.touchDragStart()
      h.moveTo(20)
      h.touchEnd()
      h.frames()
      h.advance(260)
      h.moveTo(50)
      h.frames()
    },
    following: false,
    pins: 0
  },
  {
    name: 'wheel -10 then scroll to 10, scrollend, grow 20',
    run: (h) => {
      h.wheel(-10)
      h.moveTo(10)
      h.scrollEnd()
      h.grow(20)
    },
    following: false,
    pins: 0
  },
  {
    name: 'ArrowUp then scroll to 40, scrollend, grow 20',
    run: (h) => {
      h.keyDown('ArrowUp')
      h.moveTo(40)
      h.scrollEnd()
      h.grow(20)
    },
    following: false,
    pins: 0
  },
  {
    name: 'scrollbar press, scroll to 30, pointerup, grow 20',
    run: (h) => {
      h.pointerDown(697)
      h.moveTo(30)
      h.pointerUp()
      h.grow(20)
    },
    following: false,
    pins: 0
  },
  {
    name: 'content press, scroll to 30, grow 20 (still held)',
    run: (h) => {
      h.pointerDown(350)
      h.moveTo(30)
      h.grow(20)
    },
    following: false,
    pins: 0
  },
  {
    name: 'scrollbar press, scroll to 120, scroll to 30, grow 20 (still held)',
    run: (h) => {
      h.pointerDown(697)
      h.moveTo(120)
      h.moveTo(30)
      h.grow(20)
    },
    following: false,
    pins: 0
  },
  {
    name: 'scrollbar press, scroll to 120, scroll to 30, pointerup stays detached above 4px',
    run: (h) => {
      h.pointerDown(697)
      h.moveTo(120)
      h.moveTo(30)
      h.pointerUp()
    },
    following: false,
    pins: 0
  },
  {
    name: 'scrollbar press, scroll to 120, scroll to 3, pointerup re-arms inside 4px',
    run: (h) => {
      h.pointerDown(697)
      h.moveTo(120)
      h.moveTo(3)
      h.pointerUp()
    },
    following: true,
    pins: 0
  },
  {
    name: 'forwarded wheel -20 then scroll to 20, two frames',
    run: (h) => {
      h.scroll().recordReaderScroll()
      h.scroll().forwardedGesture({ kind: 'wheel', deltaY: -20, zoom: false })
      h.moveTo(20)
      h.frames()
    },
    following: false,
    pins: 0
  },
  {
    name: 'scroll to 20 then forwarded wheel -20, two frames',
    run: (h) => {
      h.moveTo(20)
      h.scroll().recordReaderScroll()
      h.scroll().forwardedGesture({ kind: 'wheel', deltaY: -20, zoom: false })
      h.frames()
    },
    following: false,
    pins: 0
  },
  {
    name: 'scrollbar press, pointerup, no scroll',
    run: (h) => {
      h.pointerDown(697)
      h.pointerUp()
    },
    following: true,
    pins: 0
  },
  {
    name: 'wheel -40 then scroll to 40, then scroll to 10 stays detached above 4px',
    run: (h) => {
      h.wheel(-40)
      h.moveTo(40)
      h.moveTo(10)
    },
    following: false,
    pins: 0
  },
  {
    name: 'wheel -40 then scroll to 40, then scroll to 3 re-arms inside 4px',
    run: (h) => {
      h.wheel(-40)
      h.moveTo(40)
      h.moveTo(3)
    },
    following: true,
    pins: 0
  },
  {
    name: 'detached at 30 (wheel up), content press, pointerup',
    run: (h) => {
      h.wheel(-30)
      h.moveTo(30)
      h.pointerDown(350)
      h.pointerUp()
    },
    following: false,
    pins: 0
  },
  {
    name: 'scroll to 120 with no input, two frames',
    run: (h) => {
      h.moveTo(120)
      h.frames()
    },
    following: true,
    pins: 1
  },
  {
    name: 'forwarded-2px-steps-scroll-first',
    run: (h) => {
      for (let i = 0; i < 3; i++) {
        h.advance(300)
        const distance =
          h.scroller.scrollHeight - h.scroller.clientHeight - h.scroller.scrollTop + 2
        h.moveTo(distance)
        h.scroll().forwardedGesture({ kind: 'wheel', deltaY: -2, zoom: false })
        h.frames()
      }
      expect(h.scroller.scrollHeight - h.scroller.clientHeight - h.scroller.scrollTop).toBe(6)
    },
    following: false,
    pins: 0
  },
  {
    name: 'probe-content-pointerup-before-scroll-event',
    run: (h) => {
      h.pointerDown(350)
      h.scroller.scrollTop = 2470
      h.pointerUp()
      h.moveTo(30)
      h.frames()
    },
    following: false,
    pins: 0
  },
  {
    name: 'probe-forwarded-touch-held-reapproach-grow',
    run: (h) => {
      h.scroll().forwardedGesture({ kind: 'touch-drag' })
      h.moveTo(120)
      h.scroll().forwardedGesture({ kind: 'touch-drag' })
      h.moveTo(30)
      h.grow(20)
      h.frames()
    },
    following: false,
    pins: 0
  },
  {
    name: 'scrollbar press, drag up 32, sub-pixel +0.5 settle while held, pointerup, grow 20',
    run: (h) => {
      h.pointerDown(697)
      h.moveTo(32)
      h.moveTo(31.5)
      h.pointerUp()
      h.grow(20)
    },
    following: false,
    pins: 0
  },
  {
    name: 'marked shrink resize-first stays detached above 4px',
    run: (h) => {
      h.scroll().readerLeavesEnd()
      h.moveTo(32)
      h.grow(480)
      h.grow(-480)
    },
    following: false,
    pins: 0
  },
  {
    name: 'detached inside 48px (d = 30) plus 20px shrink stays detached',
    run: (h) => {
      h.wheel(-30)
      h.moveTo(30)
      h.grow(-20)
    },
    following: false,
    pins: 0
  },
  {
    name: 'queued marked application landing during hold does not re-arm on release',
    run: (h) => {
      h.pointerDown(697)
      h.moveTo(100)
      h.setScrollHeight(2800)
      h.queuedMark(3)
      h.pendingApplication({ scrollTop: 2297, scrollHeight: 2800, clientHeight: 500 })
      h.pointerUp()
      h.scrollEvent()
      h.grow(20)
      expect(h.returns()).toBe(0)
      expect(h.scroller.scrollTop).toBe(2297)
    },
    following: false,
    pins: 0
  },
  {
    name: 'delayed selection scroll past 250ms after pointerup stays detached',
    run: (h) => {
      h.pointerDown(350)
      h.scroller.scrollTop = 2470
      h.pointerUp()
      h.advance(260)
      h.scrollEvent()
      h.frames()
      expect(h.scroller.scrollTop).toBe(2470)
    },
    following: false,
    pins: 0
  },
  {
    name: 'probe-touch-sub4-late-tail detaches after 260ms inertia',
    run: (h) => {
      h.touchDragStart()
      h.moveTo(3)
      h.touchEnd()
      h.frames()
      h.advance(260)
      h.moveTo(20)
      h.frames()
      expect(h.scroller.scrollTop).toBe(2480)
    },
    following: false,
    pins: 0
  }
])('transcript scroll input invariant: $name', ({ run, following, pins }) => {
  const h = createHarness()
  try {
    act(() => {
      run(h)
    })
    expect(h.scroll().isFollowingEnd()).toBe(following)
    expect(h.pins()).toBe(pins)
  } finally {
    h.cleanup()
  }
})
