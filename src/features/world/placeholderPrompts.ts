import type { FixtureKind, PlaceholderKind } from '@/types'

/** Preset Meshy prompts keyed by catalog id. */
export const PLACEHOLDER_PROMPTS: Record<string, string> = {
  U01: 'futuristic floating space habitat platform, hexagonal deck, emissive cyan edge ring, sci-fi hard surface, game-ready low poly',
  U02: 'cylindrical orbital station landing pad, metal grating, subtle wear, emissive runway lights',
  U03: 'massive ringworld segment horizon arc, distant scale, low detail silhouette',
  U04: 'rocky asteroid cluster, low poly, space mining aesthetic',
  U05: 'dormant moon sphere with crater detail, gray, distant backdrop scale',
  U06: 'energy shield dome hemisphere, translucent blue force field, sci-fi',
  U07: 'space elevator cable anchor tower, thin spire, glowing base',
  U08: 'holographic billboard frame empty, cyberpunk, emissive edges',
  S01: 'modular sci-fi floor tile panel 2m square, brushed metal with subtle grid lines, PBR game asset',
  S02: 'wooden floor plank module, warm oak, seamless tile, game-ready',
  S03: 'straight interior wall panel 3m x 2.5m, white paint, baseboard, game modular',
  S04: 'interior wall corner piece 90 degree, matching white paint modular',
  S05: 'exposed brick wall segment modular, red brick, game-ready',
  S06: 'modern interior door frame with closed door, wood, handle, modular',
  S07: 'rectangular window frame with glass panes, white trim, modular',
  S08: 'drop ceiling tile 2m square with recessed light, office style modular',
  S09: 'straight staircase 12 steps, metal rail, modular game asset',
  S10: 'foundation slab with rebar texture, construction phase, flat',
  G01: 'bioluminescent alien flower in hydroponic pot, sci-fi garden',
  G02: 'crystalline bush cluster, glowing purple, low poly',
  G03: 'futuristic tree with neon leaves, slender trunk',
  G04: 'park bench, metal and wood slats, outdoor',
  G05: 'stone fountain with water basin, garden centerpiece',
  G06: 'garden lantern post, warm light emissive',
}

export const FIXTURE_SKIN_PROMPTS: Partial<Record<FixtureKind, string>> = {
  bed: 'modern queen bed, upholstered headboard, low poly game furniture',
  desk: 'office desk with drawer, wood top, metal legs',
  sofa: 'three seat couch, gray fabric, contemporary',
  table: 'dining table for four, round wood top',
  armchair: 'upholstered armchair, contemporary',
  dresser: 'wooden dresser with drawers, bedroom furniture',
  wardrobe: 'tall wardrobe closet, wood doors',
  bookshelf: 'wooden bookshelf five shelves',
  tv: 'flat screen TV on stand, modern',
  fridge: 'stainless steel refrigerator, single door',
  stove: 'gas range stove with oven, stainless',
  washer: 'front load washing machine, white',
  sink: 'kitchen sink base cabinet, double basin',
  toilet: 'modern toilet, ceramic, compact',
  bathtub: 'bathtub alcove with tile surround',
  workbench: 'garage workbench with pegboard, sturdy',
  shelving: 'industrial metal shelving unit 5 tier',
  door: 'interior panel door with knob, wood',
  window: 'double hung window with white frame',
  stairs: 'wooden staircase L-shape with rail',
  counter: 'kitchen counter segment with cabinet doors, modular',
}

export function defaultPromptForKind(kind: PlaceholderKind, fixtureKind?: FixtureKind): string {
  if (kind === 'fixture-skin' && fixtureKind) {
    return FIXTURE_SKIN_PROMPTS[fixtureKind] ?? `${fixtureKind} furniture, low poly game asset`
  }
  const byKind: Partial<Record<PlaceholderKind, string>> = {
    'habitat-shell': PLACEHOLDER_PROMPTS.U01!,
    'floor-slab': PLACEHOLDER_PROMPTS.S01!,
    'wall-segment': PLACEHOLDER_PROMPTS.S03!,
    'wall-corner': PLACEHOLDER_PROMPTS.S04!,
    'door-frame': PLACEHOLDER_PROMPTS.S06!,
    'window-frame': PLACEHOLDER_PROMPTS.S07!,
    'ceiling-panel': PLACEHOLDER_PROMPTS.S08!,
    stairs: PLACEHOLDER_PROMPTS.S09!,
    'structure-footprint': PLACEHOLDER_PROMPTS.S10!,
    'exterior-prop': PLACEHOLDER_PROMPTS.U03!,
    'garden-prop': PLACEHOLDER_PROMPTS.G01!,
  }
  return byKind[kind] ?? 'sci-fi modular game asset, low poly, PBR'
}

export function wallPhotoPrompt(notes?: string): string {
  const extra = notes?.trim() ? `, ${notes.trim()}` : ''
  return `Photorealistic interior wall section matching the reference photos, seamless modular panel${extra}, clean PBR textures, game-ready 1m x 2m`
}
