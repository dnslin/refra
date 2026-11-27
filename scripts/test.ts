import { spawnSync } from 'node:child_process'
import { globSync } from 'node:fs'

const pattern = process.argv[2] === 'plugin' ? 'tests/plugin-*.test.ts' : 'tests/**/*.test.ts'
const files = globSync(pattern)
if (files.length === 0) {
  console.error(`No tests found: expected ${pattern}`)
  process.exitCode = 1
} else {
  const result = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
}
