import type { TourFile } from './tour'

/**
 * The tour currently being visited, held in memory between the Visit page
 * (which loads it from a file or code) and the tour walkthrough. Deliberately
 * not persisted: closing the app ends the visit.
 */
let current: TourFile | null = null

export function setCurrentTour(tour: TourFile | null) {
  current = tour
}

export function getCurrentTour(): TourFile | null {
  return current
}
