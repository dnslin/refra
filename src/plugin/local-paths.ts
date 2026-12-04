import { isAbsolute, relative, toNamespacedPath } from 'node:path'

/** Windows accepts drive/name case and either separator; symlink targets still differ. */
export function samePath(left: string, right: string): boolean {
  return process.platform === 'win32' ? relative(left, right) === '' : left === right
}

/** Only SQLite file paths need Win32's extended-length form; keep memory/temp names intact. */
export function sqliteFilename(path: string): string {
  return isAbsolute(path) ? toNamespacedPath(path) : path
}
