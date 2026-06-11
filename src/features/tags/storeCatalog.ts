/** Mount-type categories — "ways to give physical things an identity". */
export type MountCategory =
  | 'stick'
  | 'hang'
  | 'magnet'
  | 'screw'
  | 'clip'
  | 'tie'
  | 'patch'
  | 'nfc'
  | 'diy'

export interface MountCategoryMeta {
  id: MountCategory
  label: string
  emoji: string
  blurb: string
}

export const MOUNT_CATEGORIES: MountCategoryMeta[] = [
  { id: 'stick', label: 'Stick', emoji: '🏷️', blurb: 'Adhesive stickers & labels' },
  { id: 'hang', label: 'Hang', emoji: '🎫', blurb: 'Keychain, loop & hang tags' },
  { id: 'magnet', label: 'Magnet', emoji: '🧲', blurb: 'Snap onto metal surfaces' },
  { id: 'screw', label: 'Screw', emoji: '🔩', blurb: 'Permanent mounted plates' },
  { id: 'clip', label: 'Clip', emoji: '📎', blurb: 'Removable clip-on tags' },
  { id: 'tie', label: 'Tie', emoji: '🔗', blurb: 'Zip-tie through handles' },
  { id: 'patch', label: 'Patch', emoji: '🩹', blurb: 'Velcro patches for gear' },
  { id: 'nfc', label: 'Tap NFC', emoji: '📡', blurb: 'Tap-to-open premium tags' },
  { id: 'diy', label: 'DIY', emoji: '🖨️', blurb: 'Print your own at home' },
]

export interface StoreProduct {
  id: string
  category: MountCategory
  emoji: string
  name: string
  tagline: string
  quantity: string
  bestFor: string
  price: string
  accent: string
  /** Available with an embedded NFC chip (QR always included as fallback). */
  nfcOption?: boolean
  /** Marks a not-yet-shippable concept (DIY / coming soon). */
  comingSoon?: boolean
  /**
   * Player level required before this product can be ordered. Gear is earned:
   * cataloguing unlocks the right to buy the premium mounts.
   */
  minLevel?: number
}

const INDIGO = '#6366f1'
const SKY = '#0ea5e9'
const AMBER = '#f59e0b'
const EMERALD = '#10b981'
const ROSE = '#f43f5e'
const VIOLET = '#8b5cf6'
const SLATE = '#64748b'

export const STORE_PRODUCTS: StoreProduct[] = [
  // Stick
  {
    id: 'sticker-waterproof-25',
    category: 'stick',
    emoji: '🏷️',
    name: 'Waterproof Sticker Pack',
    tagline: '25 waterproof QR stickers',
    quantity: '25 stickers',
    bestFor: 'Cardboard boxes, totes, shelves, drawers & flat surfaces',
    price: '$9.99',
    accent: INDIGO,
  },
  {
    id: 'sticker-mini-50',
    category: 'stick',
    emoji: '🔖',
    name: 'Mini Sticker Pack',
    tagline: '50 small QR labels',
    quantity: '50 mini stickers',
    bestFor: 'Parts bins, small boxes & inventory trays',
    price: '$12.99',
    accent: INDIGO,
    minLevel: 2,
  },
  // Hang / keychain / loop
  {
    id: 'keychain-5',
    category: 'hang',
    emoji: '🔑',
    name: 'Keychain Bag Tags',
    tagline: '5 durable keychain QR tags',
    quantity: '5 tags',
    bestFor: 'Backpacks, tool bags, luggage, camera bags & saddlebags',
    price: '$19.99',
    accent: SKY,
    minLevel: 3,
    nfcOption: true,
  },
  {
    id: 'hang-10',
    category: 'hang',
    emoji: '🎫',
    name: 'Hang Tag Pack',
    tagline: '10 durable hang tags',
    quantity: '10 hang tags',
    bestFor: 'Storage-unit items, furniture, seasonal gear & bikes',
    price: '$11.99',
    accent: SKY,
    minLevel: 2,
  },
  // Magnet
  {
    id: 'magnet-squares-25',
    category: 'magnet',
    emoji: '🧲',
    name: 'Magnetic Shelf Tags',
    tagline: '25 magnetic QR squares',
    quantity: '25 magnets',
    bestFor: 'Metal racks, steel bins, lockers & filing cabinets',
    price: '$24.99',
    accent: AMBER,
    minLevel: 4,
    nfcOption: true,
  },
  {
    id: 'magnet-strips-10',
    category: 'magnet',
    emoji: '🧲',
    name: 'Magnetic Shelf Strips',
    tagline: '10 long magnetic label strips',
    quantity: '10 strips',
    bestFor: 'Shelf edges & equipment racks',
    price: '$22.99',
    accent: AMBER,
    minLevel: 4,
  },
  {
    id: 'magnet-toolbox-10',
    category: 'magnet',
    emoji: '🧰',
    name: 'Magnetic Toolbox Plates',
    tagline: '10 magnetic toolbox plates',
    quantity: '10 plates',
    bestFor: 'Toolboxes, machinery & vehicles',
    price: '$26.99',
    accent: AMBER,
    minLevel: 5,
    nfcOption: true,
  },
  // Screw / rivet
  {
    id: 'screw-metal-5',
    category: 'screw',
    emoji: '🔩',
    name: 'Metal Gear Plates',
    tagline: '5 engraved screw-mount plates',
    quantity: '5 metal plates',
    bestFor: 'Trailers, workbenches, shop machines & permanent gear',
    price: '$34.99',
    accent: SLATE,
    minLevel: 6,
    nfcOption: true,
  },
  // Clip
  {
    id: 'clip-20',
    category: 'clip',
    emoji: '📎',
    name: 'Clip-On Bin Tags',
    tagline: '20 removable clip tags',
    quantity: '20 clips',
    bestFor: 'Bins, parts trays, drawers & storage racks',
    price: '$14.99',
    accent: EMERALD,
    minLevel: 3,
  },
  // Tie
  {
    id: 'ziptie-20',
    category: 'tie',
    emoji: '🔗',
    name: 'Zip-Tie Tags',
    tagline: '20 zip-tie QR tags',
    quantity: '20 tags',
    bestFor: 'Crates, wire shelves, bikes, lawn equipment & cages',
    price: '$13.99',
    accent: EMERALD,
    minLevel: 2,
  },
  // Patch / velcro
  {
    id: 'velcro-5',
    category: 'patch',
    emoji: '🩹',
    name: 'Velcro QR Patches',
    tagline: '5 velcro-backed QR patches',
    quantity: '5 patches',
    bestFor: 'Backpacks, tactical & camera gear, soft cases',
    price: '$17.99',
    accent: ROSE,
    minLevel: 4,
    nfcOption: true,
  },
  // NFC premium
  {
    id: 'nfc-premium-5',
    category: 'nfc',
    emoji: '📡',
    name: 'NFC + QR Premium Tags',
    tagline: '5 tap-to-open NFC tags',
    quantity: '5 NFC tags',
    bestFor: 'Fast access, businesses & premium gear (QR fallback included)',
    price: '$29.99',
    accent: VIOLET,
    minLevel: 8,
    nfcOption: true,
  },
  // DIY
  {
    id: 'diy-print',
    category: 'diy',
    emoji: '🖨️',
    name: 'Printable QR Sheets',
    tagline: 'Print your own at home',
    quantity: 'Unlimited',
    bestFor: 'Avery labels, shipping labels, wallet cards & shelf tags',
    price: 'Free',
    accent: SLATE,
    comingSoon: true,
  },
]

export interface StorePack {
  id: string
  emoji: string
  name: string
  contents: string[]
  bestFor: string
  price: string
  accent: string
  featured?: boolean
  /** Player level required before this pack can be ordered. */
  minLevel?: number
}

export const STORE_PACKS: StorePack[] = [
  {
    id: 'pack-starter',
    emoji: '🚀',
    name: 'Starter Pack',
    contents: ['25 waterproof stickers', '5 hang tags', '1 durable backpack tag'],
    bestFor: 'Getting your whole home tagged fast',
    price: '$24.99',
    accent: INDIGO,
    featured: true,
  },
  {
    id: 'pack-garage',
    emoji: '🧰',
    name: 'Garage Pack',
    contents: ['25 magnetic shelf tags', '10 metal/plastic toolbox tags', '50 stickers'],
    bestFor: 'Garages, workshops & metal shelving',
    price: '$49.99',
    accent: AMBER,
    minLevel: 5,
    featured: true,
  },
  {
    id: 'pack-mobile',
    emoji: '🎒',
    name: 'Mobile Gear Pack',
    contents: ['5 keychain tags', '5 velcro QR patches', '10 mini stickers'],
    bestFor: 'Backpacks, bags & everyday carry',
    price: '$29.99',
    accent: SKY,
    minLevel: 3,
    featured: true,
  },
  {
    id: 'pack-shop',
    emoji: '🏭',
    name: 'Shop Pack',
    contents: ['100 stickers', '25 magnetic tags', '10 screw-mount plates', '10 zip-tie tags'],
    bestFor: 'Serious inventory, makerspaces & small business',
    price: '$79.99',
    accent: SLATE,
    minLevel: 10,
  },
  {
    id: 'pack-moto',
    emoji: '🏍️',
    name: 'Motorcycle / Contractor Pack',
    contents: ['Metal gear tags', 'Zip-tie tags', 'Keychain tags', 'Waterproof stickers'],
    bestFor: 'On-the-road gear & job-site equipment',
    price: '$59.99',
    accent: ROSE,
    minLevel: 6,
  },
]
