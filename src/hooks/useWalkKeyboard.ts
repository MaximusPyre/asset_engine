import { useEffect, type MutableRefObject } from 'react'

/** WASD / arrow keys for first-person walk mode (PC + keyboard users). */
export function useWalkKeyboard(
  enabled: boolean,
  moveRef: MutableRefObject<{ x: number; y: number }>,
) {
  useEffect(() => {
    if (!enabled) return

    const pressed = new Set<string>()

    const sync = () => {
      let x = 0
      let y = 0
      if (pressed.has('KeyW') || pressed.has('ArrowUp')) y += 1
      if (pressed.has('KeyS') || pressed.has('ArrowDown')) y -= 1
      if (pressed.has('KeyA') || pressed.has('ArrowLeft')) x -= 1
      if (pressed.has('KeyD') || pressed.has('ArrowRight')) x += 1
      const len = Math.hypot(x, y)
      if (len > 1e-6) {
        x /= len
        y /= len
      }
      moveRef.current = { x, y }
    }

    const isTypingTarget = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false
      const tag = el.tagName
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return
      if (!['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        return
      }
      e.preventDefault()
      pressed.add(e.code)
      sync()
    }

    const onKeyUp = (e: KeyboardEvent) => {
      pressed.delete(e.code)
      sync()
    }

    const onBlur = () => {
      pressed.clear()
      moveRef.current = { x: 0, y: 0 }
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      moveRef.current = { x: 0, y: 0 }
    }
  }, [enabled, moveRef])
}
