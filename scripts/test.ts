import { globSync } from 'node:fs'
import { resolve } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { run } from 'node:test'
import type { EventData } from 'node:test'
import { spec } from 'node:test/reporters'

export async function runTests(files: string[], deadline = 240_000) {
  if (files.length === 0) {
    console.error('No tests found')
    process.exitCode = 1
    return
  }
  const controller = new AbortController(), active = new Set<string>()
  const label = (data: Pick<EventData.TestDequeue, 'file' | 'line' | 'column' | 'name'>) => `${data.file}:${data.line}:${data.column} ${data.name}`
  const timer = setTimeout(() => {
    process.exitCode = 1
    console.error(`Test run exceeded ${deadline}ms; still running:\n${[...active].join('\n')}`)
    controller.abort(new Error('Test run deadline exceeded'))
  }, deadline)
  const tests = run({ files, concurrency: true, signal: controller.signal })
  tests.on('test:dequeue', data => {
    active.add(label(data))
    if (data.file && resolve(data.name) === data.file) console.error(`[test:file:start] ${data.file}`)
  })
  tests.on('test:complete', data => { active.delete(label(data)) })
  tests.on('test:fail', () => { process.exitCode = 1 })
  try { await pipeline(tests, spec(), process.stdout) } finally { clearTimeout(timer) }
}

if (import.meta.main) {
  const pattern = process.argv[2] === 'plugin' ? 'tests/plugin-*.test.ts' : 'tests/**/*.test.ts'
  await runTests(globSync(pattern))
}
