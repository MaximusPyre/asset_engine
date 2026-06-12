/** Human label for a building floor number (0 = main). */
export function floorLabel(floor: number): string {
  if (floor === 0) return 'Main floor'
  if (floor === -1) return 'Basement'
  if (floor < -1) return `Basement ${Math.abs(floor)}`
  return `Floor ${floor + 1}`
}

/** Choices offered in the room form, top floor first. */
export const FLOOR_CHOICES = [3, 2, 1, 0, -1, -2]
