/** Shared copy for the quick-start guide and in-app hints. */

export interface GuideStep {
  title: string
  body: string
  emoji: string
}

export const GUIDE_INTRO =
  'You do not need a printer or purchased tags. The app works with a Sharpie and your phone.'

export const MARK_BOX_STEPS: GuideStep[] = [
  {
    emoji: '✏️',
    title: 'Write the code on the box',
    body: 'Every container gets a code like BX-CY3M. Grab a marker and write it on the box, bag, or shelf — big and clear.',
  },
  {
    emoji: '📦',
    title: 'Add what is inside',
    body: 'Open the container in the app and log items (name, photo, value). You can also add a photo of the container itself so you recognise it visually.',
  },
  {
    emoji: '📷',
    title: 'Scan it later to open instantly',
    body: 'Tap Scan / Find → Scan a written code. Point your camera at the code on the box. The app reads it and opens this container.',
  },
]

export const FIND_WITHOUT_SCAN_STEPS: GuideStep[] = [
  {
    emoji: '🔍',
    title: 'Search from Home or Find',
    body: 'Search for an item name (e.g. "charger"). The app shows which container holds it and the location path.',
  },
  {
    emoji: '🌍',
    title: 'Browse the World tree',
    body: 'See buildings, rooms, and containers in one hierarchy. Tap any node to open it.',
  },
  {
    emoji: '📋',
    title: 'Open from lists',
    body: 'Containers, Locations, and the dashboard all let you tap straight into a container — no scanning required.',
  },
]

export const OPTIONAL_FASTER_STEPS: GuideStep[] = [
  {
    emoji: '🏷️',
    title: 'Handwritten code (free)',
    body: 'Sharpie + camera OCR. Same code the app assigned — zero hardware cost.',
  },
  {
    emoji: '▦',
    title: 'Printed QR label',
    body: 'If you have a label printer, export or print a QR from the container page.',
  },
  {
    emoji: '📲',
    title: 'NFC / Manticore tags',
    body: 'Stickers, keychains, and tap tags are optional upgrades when your inventory grows.',
  },
]
