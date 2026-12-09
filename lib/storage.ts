export const ASSET_BUCKET = 'assets'

// Supabase Storage rejects any other character with "Invalid key".
// https://github.com/supabase/storage/blob/master/src/storage/limits.ts
const STORAGE_OBJECT_KEY = /^[A-Za-z0-9_/!.*'() &$=@;:+,?-]+$/
const STORAGE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function isSafeStorageKey(key: string) {
  return STORAGE_OBJECT_KEY.test(key) && !key.includes('//')
}

export function storageObjectPath(ownerId: string, assetId: string, objectId: string, extension: string) {
  if (!STORAGE_UUID.test(ownerId) || !STORAGE_UUID.test(assetId) || !STORAGE_UUID.test(objectId)) {
    throw new Error('存储路径无效')
  }
  const safeExtension = /^[a-z0-9]{1,10}$/.test(extension) ? extension : 'bin'
  const path = `${ownerId}/${assetId}/${objectId}.${safeExtension}`
  if (!isSafeStorageKey(path)) throw new Error('存储路径无效')
  return path
}
