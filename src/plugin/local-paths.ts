import { relative } from 'node:path'

/** Windows accepts drive/name case and either separator; symlink targets still differ. */
export function samePath(left: string, right: string): boolean {
  return process.platform === 'win32' ? relative(left, right) === '' : left === right
}
