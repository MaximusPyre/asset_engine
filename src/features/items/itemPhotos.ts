import type { Item } from '@/types'

/** eBay allows up to 12 photos on most listings. */
export const MAX_ITEM_PHOTOS = 12

/** All gallery photos for an item (legacy `photo` included). */
export function itemPhotoList(
  item: Pick<Item, 'photos' | 'photo' | 'modelIcon'> | null | undefined,
): Blob[] {
  if (!item) return []
  if (item.photos?.length) return item.photos.slice(0, MAX_ITEM_PHOTOS)
  if (item.photo) return [item.photo]
  if (item.modelIcon) return [item.modelIcon]
  return []
}

/** Thumbnail / primary photo (first in gallery). */
export function primaryItemPhoto(
  item: Pick<Item, 'photos' | 'photo' | 'modelIcon'> | null | undefined,
): Blob | null {
  return itemPhotoList(item)[0] ?? null
}

/**
 * What lists and avatars should show: a 3D-scan cutout beats a raw photo
 * when one exists (clean background, matches the model view).
 */
export function displayItemPhoto(
  item: Pick<Item, 'photos' | 'photo' | 'modelIcon'> | null | undefined,
): Blob | null {
  if (!item) return null
  return item.modelIcon ?? primaryItemPhoto(item)
}
