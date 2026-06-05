/**
 * Turn a box's normalised map position (0-1) into a crude, human-friendly
 * directional hint relative to the room, e.g. "back-left" or "center".
 *
 * Convention: y = 0 is the back of the room, y = 1 is the front (entrance).
 */

function verticalBand(y: number): string {
  if (y < 0.34) return 'back'
  if (y > 0.66) return 'front'
  return ''
}

function horizontalBand(x: number): string {
  if (x < 0.34) return 'left'
  if (x > 0.66) return 'right'
  return ''
}

/** Short tag suitable for a badge, e.g. "back-left", "front", "center". */
export function positionTag(x: number, y: number): string {
  const parts = [verticalBand(y), horizontalBand(x)].filter(Boolean)
  return parts.length === 0 ? 'center' : parts.join('-')
}

/** Full sentence, e.g. "Toward the back-left of the room." */
export function positionHint(x: number, y: number): string {
  const tag = positionTag(x, y)
  if (tag === 'center') return 'Around the center of the room.'
  return `Toward the ${tag} of the room.`
}
