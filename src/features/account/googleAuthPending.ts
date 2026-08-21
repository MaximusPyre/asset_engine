/** Avoid claiming the same OAuth pending token twice (cold start + appUrlOpen). */
const STORAGE_KEY = 'manticore.auth.pending'
const inFlight = new Set<string>()
const finished = new Set<string>()
const queue: string[] = []
let flush: (() => void) | null = null

export function parseAuthPending(url: string): string | null {
  const match = /[?&]pending=([^&#]+)/.exec(url)
  return match ? decodeURIComponent(match[1]) : null
}

export function shouldClaimPending(pending: string): boolean {
  if (finished.has(pending) || inFlight.has(pending)) return false
  inFlight.add(pending)
  return true
}

export function finishPendingClaim(pending: string, ok: boolean): void {
  inFlight.delete(pending)
  if (ok) {
    finished.add(pending)
    sessionStorage.removeItem(STORAGE_KEY)
  }
}

/** AppShell pushes here; AccountContext drains when ready. */
export function queuePendingAuth(pending: string): void {
  const id = pending.trim()
  if (!id || finished.has(id) || inFlight.has(id) || queue.includes(id)) return
  sessionStorage.setItem(STORAGE_KEY, id)
  queue.push(id)
  flush?.()
}

export function bindPendingAuthFlush(fn: () => void): () => void {
  flush = fn
  const stored = sessionStorage.getItem(STORAGE_KEY)
  if (stored && !finished.has(stored) && !inFlight.has(stored) && !queue.includes(stored)) {
    queue.push(stored)
  }
  fn()
  return () => {
    if (flush === fn) flush = null
  }
}

export function drainPendingAuthQueue(): string[] {
  if (queue.length === 0) return []
  const next = [...new Set(queue)]
  queue.length = 0
  return next
}
