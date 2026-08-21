import type * as THREE from 'three'
import { dressCosmicWorld } from '@/features/rooms/cosmicDressing'
import { dressWorld, type Dressing } from '@/features/rooms/worldDressing'

export type WorldDressingTheme = 'cosmic' | 'classic'

const THEME_KEY = 'mae-world-dressing'

export function getWorldDressingTheme(): WorldDressingTheme {
  try {
    return localStorage.getItem(THEME_KEY) === 'classic' ? 'classic' : 'cosmic'
  } catch {
    return 'cosmic'
  }
}

export function dressWorldScene(
  scene: THREE.Scene,
  opts: Parameters<typeof dressWorld>[1],
): Dressing {
  if (getWorldDressingTheme() === 'classic') return dressWorld(scene, opts)
  return dressCosmicWorld(scene, opts)
}

export function worldClearColor(): number {
  return getWorldDressingTheme() === 'classic' ? 0xd9edfb : 0x020617
}

export function worldToneExposure(): number {
  return getWorldDressingTheme() === 'classic' ? 1.12 : 1.25
}
