import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import type { TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

const exec = promisify(execFile), repo = resolve(import.meta.dirname, '..')
async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'refra-test-runner-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, 'tests'))
  return root
}
async function launch(root: string, script = join(repo, 'scripts/test.ts')) {
  const env = { ...process.env }
  delete env.NODE_TEST_CONTEXT
  try { return { code: 0, ...await exec(process.execPath, [script], { cwd: root, env, timeout: 8000 }) } }
  catch (error) {
    const result = error as Error & { code?: number | string; stdout: string; stderr: string }
    assert.equal(typeof result.code, 'number', result.message)
    return { code: result.code, stdout: result.stdout, stderr: result.stderr }
  }
}

test('test runner preserves failures and still executes an independent test file', async t => {
  const root = await fixture(t)
  await writeFile(join(root, 'tests/failure.test.ts'), "import test from 'node:test'; import assert from 'node:assert/strict'; test('intentional assertion failure', () => assert.equal(1, 2))")
  await writeFile(join(root, 'tests/independent.test.ts'), "import test from 'node:test'; import { writeFileSync } from 'node:fs'; test('independent execution', () => writeFileSync('executed', 'yes'))")
  const result = await launch(root)
  assert.equal(result.code, 1)
  assert.match(result.stdout, /intentional assertion failure/)
  assert.equal(await readFile(join(root, 'executed'), 'utf8'), 'yes')
})

test('test runner bounds stuck cleanup and reports the actual unfinished test', async t => {
  // The deadline runs in an independent Node process; parent fake timers cannot abort its real test workers.
  const root = await fixture(t)
  await writeFile(join(root, 'tests/hanging.test.ts'), "import test from 'node:test'; test('unfinished cleanup', t => { t.after(() => new Promise(() => {})) }); setInterval(() => {}, 1000)")
  const script = join(root, 'run.mjs')
  await writeFile(script, `import { runTests } from ${JSON.stringify(pathToFileURL(join(repo, 'scripts/test.ts')).href)}; await runTests(['tests/hanging.test.ts'], 2000)`)
  const result = await launch(root, script)
  assert.equal(result.code, 1)
  assert.match(result.stderr, /Test run exceeded 2000ms; still running:/)
  assert.match(result.stderr, /hanging\.test\.ts:\d+:\d+ unfinished cleanup/)
  assert.match(result.stdout, /cancelled 1/)
})

test('test runner rejects an empty test selection', async t => {
  const result = await launch(await fixture(t))
  assert.equal(result.code, 1)
  assert.match(result.stderr, /No tests found/)
})

test('package fixture reports a crashed Worker with the pending request instead of waiting forever', async t => {
  const root = await fixture(t)
  const fixtureURL = pathToFileURL(join(repo, 'tests/fixtures/packaged-application.ts')).href
  await writeFile(join(root, 'tests/crash.test.ts'), `
import test, { before, after } from 'node:test'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { preparePackage, disposePackage, fixture } from ${JSON.stringify(fixtureURL)}
before(preparePackage)
after(disposePackage)
test('pending RPC when Worker crashes', async t => {
  const f = await fixture(t)
  const broken = join(f.root, 'broken-package')
  await mkdir(broken)
  await writeFile(join(broken, 'worker.mjs'), "export default function activate(orca) { orca.panels.handle('fixture.crash', () => { setImmediate(() => process.exit(23)); return new Promise(() => {}) }) }; export function deactivate() {}")
  f.env.INTEGRATION_PACKAGE = broken
  await f.start()
  await f.request('fixture.crash')
})
`)
  const result = await launch(root)
  assert.equal(result.code, 1)
  assert.match(result.stdout + result.stderr, /fixture\.crash: Fixture Worker exited 23/)
})
