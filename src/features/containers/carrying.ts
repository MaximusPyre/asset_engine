import { useMemo, useSyncExternalStore } from 'react'
import type { Id } from '@/types'

const STORAGE_KEY = 'manticore.carrying'
const CHANGE_EVENT = 'manticore-carrying-changed'

function readIds(): Set<Id> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return new Set()
    return new Set(JSON.parse(raw) as Id[])
  } catch {
    return new Set()
  }
}

function writeIds(ids: Set<Id>): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify([...ids]))
  window.dispatchEvent(new Event(CHANGE_EVENT))
}

export function setCarrying(id: Id, on: boolean): void {
  const next = readIds()
  if (on) next.add(id)
  else next.delete(id)
  writeIds(next)
}

export function toggleCarrying(id: Id): void {
  const next = readIds()
  if (next.has(id)) next.delete(id)
  else next.add(id)
  writeIds(next)
}

export function clearCarrying(): void {
  writeIds(new Set())
}

function snapshot(): string {
  return [...readIds()].sort().join('\0')
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange)
  return () => window.removeEventListener(CHANGE_EVENT, onChange)
}

/** Mark mobile containers you're physically carrying (persists across sessions). */
export function useCarrying() {
  const snap = useSyncExternalStore(subscribe, snapshot, () => '')
  const carryingIds = useMemo(
    () => new Set(snap ? snap.split('\0') : []),
    [snap],
  )

  return {
    carryingIds,
    isCarrying: (id: Id) => carryingIds.has(id),
    setCarrying,
    toggleCarrying,
    clearCarrying,
  }
}

/** Non-hook read for arrival defaults. */
export function getCarryingIds(): Set<Id> {
  return readIds()
}
