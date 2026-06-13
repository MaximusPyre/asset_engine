/**
 * Domain models for the Manticore Asset Engine.
 *
 * All entities use string UUIDs as primary keys and carry ISO-8601
 * `createdAt` / `updatedAt` timestamps. Data is stored locally only.
 */

export type Id = string

/** ISO-8601 timestamp string. */
export type Timestamp = string

/** A 2D point in normalised (0-1) map coordinates. */
export interface Point {
  x: number
  y: number
}

/** A normalised rectangle (0-1) used to place a room on a building map. */
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** A site that contains rooms, drawn as a building-wide floor plan. */
/** A decorative plant in a building's outdoor garden (Manticore World). */
export type GardenPlantKind = 'flower' | 'bush' | 'tree'
export interface GardenPlant {
  id: string
  kind: GardenPlantKind
  /** Position on the world island, normalised to the building map (can exceed 0-1: outside the house). */
  x: number
  y: number
  /** Blossom/foliage accent colour. */
  color?: string
  /** Epoch ms; drives real-time growth stages. */
  plantedAt: number
  /** When set, render this owned decor piece's 3D model instead of a procedural plant. */
  decorId?: string
  /** User-adjusted size multiplier (world map editor), default 1. */
  scale?: number
}

export interface Building {
  id: Id
  name: string
  description?: string
  color: string
  /** Building-plan canvas dimensions in abstract map units. */
  mapWidth: number
  mapHeight: number
  /** Street address for this location (from Places or reverse geocode). */
  address?: string
  latitude?: number
  longitude?: number
  /** Google Places place id, when chosen via autocomplete. */
  placeId?: string
  /** Geofence radius for GPS arrival (meters). Defaults to 100 when unset. */
  arrivalRadiusMeters?: number
  /** Optional notes about access, parking, gate codes, etc. */
  locationNotes?: string
  /** Outdoor plants on the world island (cosmetic, bought with coins). */
  garden?: GardenPlant[]
  createdAt: Timestamp
  updatedAt: Timestamp
}

/**
 * Room floor-plan outline. `rect` fills the whole canvas; `poly` is a custom
 * outline drawn by the user. Missing shape is treated as `rect` (legacy rooms).
 */
export type RoomShape =
  | { kind: 'rect' }
  | { kind: 'poly'; points: Point[] }

/** A physical space that can hold boxes and be drawn as a floor plan. */
/**
 * A physical origin point in a room: the user sticks a QR label (or NFC tag)
 * at a known spot — a door frame, a workbench corner — and the guided-find
 * flow uses it to anchor the digital floor plan to the real room.
 */
export interface RoomAnchor {
  id: Id
  /** Short label shown in guidance, e.g. "Door" or "Workbench". */
  label: string
  /** Normalised position on the room map (0-1). */
  x: number
  y: number
  /**
   * Compass heading (degrees) measured while standing at the anchor facing
   * the top edge of the map. Lets guidance translate map directions into
   * real-world compass directions. Unset = map-only guidance.
   */
  headingDeg?: number
}

export interface Room {
  id: Id
  name: string
  description?: string
  /** Floor-plan canvas dimensions in abstract map units (drives aspect ratio). */
  mapWidth: number
  mapHeight: number
  /** Outline of the room on the map. Defaults to a full-canvas rectangle. */
  shape?: RoomShape
  /** Floor material rendered on the room map ('wood', 'tile', ...). */
  floorStyle?: string
  /** Real photo of the room shown as a build-mode reference underlay. */
  referencePhoto?: Blob
  /** Physical origin points for guided find (QR/NFC markers in the room). */
  anchors?: RoomAnchor[]
  /** Owning building, if the room has been placed in one. */
  buildingId?: Id
  /** Placement of the room on the building map (normalised 0-1). */
  buildingRect?: Rect
  /** Accent colour (hex) used for the room throughout the UI. */
  color: string
  /**
   * Vertical level within the building: 0 = main floor, positive = upper
   * floors, negative = basements. Drives floor grouping on building pages.
   */
  floor?: number
  createdAt: Timestamp
  updatedAt: Timestamp
}

/**
 * Kinds of stationary structures (furniture, appliances, architectural
 * features) that can be placed on a room map. They are landmarks for
 * relative locating — "under the bed", "by the TV" — not containers.
 */
export type FixtureKind =
  | 'bed'
  | 'sofa'
  | 'armchair'
  | 'desk'
  | 'table'
  | 'dresser'
  | 'wardrobe'
  | 'bookshelf'
  | 'tv'
  | 'fridge'
  | 'stove'
  | 'washer'
  | 'sink'
  | 'toilet'
  | 'bathtub'
  | 'door'
  | 'window'
  | 'closet'
  | 'stairs'
  | 'fireplace'
  | 'counter'
  | 'workbench'
  | 'toolchest'
  | 'shelving'
  | 'safe'
  | 'pallet'
  | 'car'
  | 'rug'
  | 'carpet'
  | 'plant'
  | 'lamp'
  | 'arcade'
  | 'aquarium'
  | 'piano'
  | 'fountain'
  | 'statue'
  | 'discoball'

/**
 * A stationary structure placed on a room's map. Fixtures make the map read
 * like the real room and anchor relative location hints for containers.
 */
export interface Fixture {
  id: Id
  roomId: Id
  kind: FixtureKind
  /** Display name; starts as the catalog label, user-renamable ("Red toolbox"). */
  name: string
  /** Normalised center position (0-1) on the room canvas. */
  x: number
  y: number
  /** Normalised footprint size (0-1 of the room canvas dimensions). */
  w: number
  h: number
  /** Rotation in degrees around the center (0 / 90 / 180 / 270). */
  rotation: number
  /** AI-reconstructed textured mesh (GLB) from a furniture 3D scan (Pro). */
  model3d?: Blob
  /** Pending mesh-generation task id; lets scans resume across restarts. */
  model3dTaskId?: string
  /** Background-removed cutout from the scan — shown on the 2D/3D maps. */
  icon?: Blob
  /** 3D model display tuning (walkthrough + dollhouse). Defaults: 1. */
  model3dScale?: number
  model3dBright?: number
  model3dContrast?: number
  /** Stairs/door link: walking "through" this fixture leads to that room. */
  linkRoomId?: Id
  /** Equipped decor skin (gacha pack reward) — swaps the rendered 3D model. */
  skinDecorId?: string
  createdAt: Timestamp
  updatedAt: Timestamp
}

/* ----------------------------- Decor (digital) ----------------------------- */

/** Rarity tiers for gacha decor drops. */
export type DecorRarity = 'common' | 'rare' | 'epic' | 'legendary'

/** What a decor piece is / what it can skin. */
export type DecorKind =
  | 'plant' // placeable on the world island garden
  | 'exterior' // placeable on the world island (statues, fountains, rocks…)
  | 'furniture-skin' // applies to any furniture fixture
  | 'structure-skin' // applies to structural fixtures (door, window, stairs…)

/**
 * A DIGITAL-ONLY cosmetic 3D model generated by AI (Meshy text-to-3D),
 * earned from Decor Packs. Never part of the real inventory/ledger —
 * it has no value, no provenance, and is excluded from insurance exports.
 */
export interface DecorItem {
  id: string
  name: string
  kind: DecorKind
  /** For skins: the fixture kind this skin applies to ('*' = any furniture). */
  skinFor?: string
  rarity: DecorRarity
  /** The generation prompt (kept for flavor text). */
  prompt: string
  /** Pack this piece came from (groups unopened pack reveals). */
  packId: string
  /** Cloud generation task id while building ('' once done). */
  taskId?: string
  /** preview → refine → ready | failed */
  stage: 'preview' | 'refine' | 'ready' | 'failed'
  /** Set true the first time the card is flipped in the pack-opening UI. */
  revealed?: boolean
  model3d?: Blob
  createdAt: Timestamp
}

export type BoxStatus = 'active' | 'archived'
/** @deprecated Alias kept during the Box -> Container rebrand. */
export type ContainerStatus = BoxStatus

/** The kind of a container; drives its icon and default mobility. */
export type ContainerType =
  | 'BOX'
  | 'TOTE'
  | 'BACKPACK'
  | 'TOOL_BAG'
  | 'SHELF'
  | 'DRAWER'
  | 'CABINET'
  | 'VEHICLE'
  | 'SUITCASE'
  | 'PELICAN_CASE'
  | 'CUSTOM'

/** What kind of place a container currently sits in. */
export type LocationType = 'building' | 'room' | 'container'

/** How a container's location was last updated. */
export type MovementSource =
  | 'manual'
  | 'arrival_gps'
  | 'arrival_manual'
  | 'transfer'
  | 'qr_scan'

/** A reference to wherever a container currently lives. */
export interface LocationRef {
  type: LocationType
  id: Id
}

/**
 * A container holds items and/or other containers. It can live directly in a
 * building, in a room, or inside another container (e.g. a backpack inside a
 * vehicle). Its physical location is derived by walking up the parent chain.
 * Drives QR codes.
 */
export interface Container {
  id: Id
  /** Short, human-readable, unique code encoded into the QR (e.g. "BX-7Q3K"). */
  code: string
  label: string
  description?: string
  /** Kind of container (box, backpack, vehicle, ...). */
  containerType: ContainerType
  /** True when this container is carried/driven around (backpack, vehicle). */
  isMobile: boolean
  /** Current location: a building, room, or another container. */
  parentType?: LocationType
  parentId?: Id
  /**
   * Owning room, if placed in one. Mirrors `parentId` when
   * `parentType === 'room'`; kept as a dedicated field so the room floor-plan
   * map and existing queries keep working.
   */
  roomId?: Id
  /** Normalised position on the room map (0-1 range), if placed. */
  x?: number
  y?: number
  color: string
  /**
   * Photo of the real container (box/bag/shelf), stored locally as an image
   * blob. Gives tagless users a strong visual identity to recognise it by.
   */
  photo?: Blob
  /**
   * 3D scan (Pro): orbit frames captured around the physical container,
   * ordered by angle. Powers the drag-to-spin model viewer.
   */
  spinFrames?: Blob[]
  /**
   * Background-removed cutout (PNG) from the 3D scan. Used as the container's
   * icon in lists, its marker on the floor plan, and its 3D-view billboard.
   */
  modelIcon?: Blob
  /** AI-reconstructed textured mesh (GLB) built from the orbit frames. */
  model3d?: Blob
  /** Pending Meshy task id — lets generation resume across app restarts. */
  model3dTaskId?: string
  status: ContainerStatus
  /** When this container was last moved to a new parent location. */
  lastMovedAt?: Timestamp
  /** How the container arrived at its current location. */
  movementSource?: MovementSource
  createdAt: Timestamp
  updatedAt: Timestamp
}

/** Logged when GPS or manual arrival detection fires at a geofenced building. */
export interface ArrivalEvent {
  id: Id
  buildingId: Id
  triggeredAt: Timestamp
  latitude: number
  longitude: number
  /** Distance from the saved building center at trigger time (meters). */
  distanceMeters: number
  source: 'gps' | 'manual'
}

/** @deprecated Alias kept during the Box -> Container rebrand. Use `Container`. */
export type Box = Container

/**
 * How a physical tag mounts to the real world. Drives the icon and the store's
 * "ways to give physical things an identity" categories. (Legacy values
 * `plastic`/`metal`/`plate` from earlier builds still render via a fallback.)
 */
export type TagMaterial =
  | 'sticker'
  | 'keychain'
  | 'magnet'
  | 'screw'
  | 'ziptie'
  | 'velcro'
  | 'clip'
  | 'hang'
  | 'nfc'

/** What a claimed physical tag points at. */
export type TagTargetType = 'container' | 'item'

export type TagStatus = 'active' | 'disabled'

/**
 * A physical Manticore tag (QR/NFC) bound to a container or item. Tags ship
 * with unique unclaimed codes; scanning an unknown code starts the claim flow.
 * A target may have multiple tags (e.g. lid + side of a toolbox).
 */
export interface Tag {
  id: Id
  /** Unique code printed on the physical tag, e.g. "MT-7Q3K9P". */
  code: string
  targetType: TagTargetType
  targetId: Id
  /** Material of the physical tag, when known. */
  material?: TagMaterial
  /** Short note about placement, e.g. "lid", "side". */
  note?: string
  status: TagStatus
  claimedAt: Timestamp
  createdAt: Timestamp
  updatedAt: Timestamp
}

/**
 * Lifecycle status of an item. Disposed items stay in the database forever —
 * the historical ledger (provenance) is the product. Only 'owned' items
 * count toward net worth.
 */
export type ItemStatus = 'owned' | 'sold' | 'lost' | 'stolen' | 'donated'

/** One entry in an item's append-only provenance log. */
export interface ItemEvent {
  /** ISO timestamp of the event. */
  at: Timestamp
  type:
    | 'acquired'
    | 'moved'
    | 'lent'
    | 'returned'
    | 'sold'
    | 'lost'
    | 'stolen'
    | 'donated'
    | 'restored'
  /** Human detail: who it was lent to, what container it moved to, etc. */
  note?: string
  /** Optional entity reference (e.g. destination container id for 'moved'). */
  ref?: Id
}

/** An inventory entry stored inside a box. */
export interface Item {
  id: Id
  boxId: Id
  name: string
  quantity: number
  notes?: string
  /** Estimated value per unit, in the user's currency. */
  value?: number
  /** Photo of the item, stored locally as an image blob. */
  photo?: Blob
  /** Lending Ledger (Pro): who currently has this item, if lent out. */
  lentTo?: string
  /** When the item was lent out. */
  lentAt?: Timestamp
  /** When the item is due back; drives the reminder notification. */
  lentDueAt?: Timestamp
  /* ----- Provenance (the insurance ledger) ----- */
  /** Lifecycle status; undefined means 'owned'. */
  status?: ItemStatus
  /** When the item was purchased/acquired (ISO date). */
  purchaseDate?: string
  /** What was paid per unit (cost basis for gain analytics). */
  purchaseCost?: number
  /** Receipt photo — the paper trail insurers love. */
  receipt?: Blob
  /* ----- 3D scan (Pro) ----- */
  /** AI-reconstructed textured mesh (GLB) from a 3D scan. */
  model3d?: Blob
  /** Pending mesh-generation task id; lets scans resume across restarts. */
  model3dTaskId?: string
  /** Background-removed cutout from the scan — used as the item's thumbnail. */
  modelIcon?: Blob
  /* ----- Loose placement (out in the world, not inside a container) ----- */
  /**
   * When set, the item lives loose in this room instead of inside a
   * container (`boxId` is '' then). Placed via the walkthrough or room map.
   */
  roomId?: Id
  /** Normalised position (0-1) on the room canvas, when placed loose. */
  posX?: number
  posY?: number
  /** Where it physically sits: open floor, on a fixture, or under one. */
  surface?: 'floor' | 'on' | 'under'
  /** The fixture it sits on/under (shelf, bed, desk…). */
  surfaceFixtureId?: Id
  /** Sale record (when status === 'sold'). */
  soldAt?: string
  soldPrice?: number
  soldFees?: number
  /** Active resale listing URL (eBay item link). */
  resaleListingUrl?: string
  /** eBay inventory SKU used for the active listing (may differ from item id). */
  resaleListingSku?: string
  /** Append-only lifecycle log: acquired, moved, lent, returned, sold… */
  history?: ItemEvent[]
  createdAt: Timestamp
  updatedAt: Timestamp
}

/** Payload shapes accepted when creating entities (server-managed fields omitted). */
export type CreateBuildingInput = Omit<Building, 'id' | 'createdAt' | 'updatedAt'>
export type CreateRoomInput = Omit<Room, 'id' | 'createdAt' | 'updatedAt'>
export type CreateContainerInput = Omit<
  Container,
  'id' | 'code' | 'createdAt' | 'updatedAt'
> & { code?: string }
/** @deprecated Alias kept during the Box -> Container rebrand. */
export type CreateBoxInput = CreateContainerInput
export type CreateItemInput = Omit<Item, 'id' | 'createdAt' | 'updatedAt'>
export type CreateFixtureInput = Omit<Fixture, 'id' | 'createdAt' | 'updatedAt'>
