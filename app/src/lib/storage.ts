export function readPangoStorage(storage: Storage, key: string): string | null {
  return storage.getItem(`pango:${key}`) ?? storage.getItem(`turbo:${key}`);
}
