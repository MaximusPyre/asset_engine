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
export interface Building {
  id: Id
  name: string
  description?: string
  color: string
  /** Building-plan canvas dimensions in abstract map units. */
  mapWidth: number
  mapHeight: number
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
export interface Room {
  id: Id
  name: string
  description?: string
  /** Floor-plan canvas dimensions in abstract map units (drives aspect ratio). */
  mapWidth: number
  mapHeight: number
  /** Outline of the room on the map. Defaults to a full-canvas rectangle. */
  shape?: RoomShape
  /** Owning building, if the room has been placed in one. */
  buildingId?: Id
  /** Placement of the room on the building map (normalised 0-1). */
  buildingRect?: Rect
  /** Accent colour (hex) used for the room throughout the UI. */
  color: string
  createdAt: Timestamp
  updatedAt: Timestamp
}

export type BoxStatus = 'active' | 'archived'

/** A container that lives in a room and holds items. Drives QR codes. */
export interface Box {
  id: Id
  /** Short, human-readable, unique code encoded into the QR (e.g. "BX-7Q3K"). */
  code: string
  label: string
  description?: string
  /** Owning room, if the box has been assigned to one. */
  roomId?: Id
  /** Normalised position on the room map (0-1 range), if placed. */
  x?: number
  y?: number
  color: string
  status: BoxStatus
  createdAt: Timestamp
  updatedAt: Timestamp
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
  createdAt: Timestamp
  updatedAt: Timestamp
}

/** Payload shapes accepted when creating entities (server-managed fields omitted). */
export type CreateBuildingInput = Omit<Building, 'id' | 'createdAt' | 'updatedAt'>
export type CreateRoomInput = Omit<Room, 'id' | 'createdAt' | 'updatedAt'>
export type CreateBoxInput = Omit<
  Box,
  'id' | 'code' | 'createdAt' | 'updatedAt'
> & { code?: string }
export type CreateItemInput = Omit<Item, 'id' | 'createdAt' | 'updatedAt'>
