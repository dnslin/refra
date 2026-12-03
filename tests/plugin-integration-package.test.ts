import assert from 'node:assert/strict'
import { cp, mkdir, readFile, readdir, rm, symlink, watch, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import test, { after, before } from 'node:test'
import { crc32 } from 'node:zlib'
import type { TestContext } from 'node:test'
import { applicationDirectories, readApplicationRuntime } from '../src/plugin/application-runtime.ts'
import { deliveryName, publishDelivery, regularDatabase } from '../src/plugin/host-protocol.ts'
import { probeSQLite } from '../src/plugin/meeting-store.ts'
import type { HostCommand, ReceiptEnvelope } from '../src/plugin/host-protocol.ts'
import { disposePackage, fixture, install, packaged, preparePackage, repo, preparation, tree } from './fixtures/packaged-application.ts'
import type { InstalledApplication, PackagedFixture } from './fixtures/packaged-application.ts'

before(preparePackage)
after(disposePackage)

function configuration(response: ReceiptEnvelope) {
  assert.ok(response.result.ok, JSON.stringify(response))
  assert.ok(response.result.value.state === 'configuration')
  return response.result.value
}


test('package includes only new application entries, relative browser assets and independent Node dependencies', async () => {
  const entries = await readdir(packaged), manifest = JSON.parse(await readFile(join(packaged, 'orca-plugin.json'), 'utf8'))
  assert.deepEqual(manifest, JSON.parse(await readFile(join(repo, 'orca-plugin.json'), 'utf8')))
  for (const name of ['worker.mjs', 'host-cli.mjs', 'skill-client.mjs', 'reminder-runner.mjs', 'refra-SKILL.md']) assert.ok(entries.includes(name), name)
  for (const name of ['src', 'node_modules', 'HOST.md', 'application-service.mjs', 'demo.html']) assert.ok(!entries.includes(name), name)
  assert.deepEqual(manifest.capabilities.map((value: {kind:string}) => value.kind), ['workspace:read', 'storage:own', 'terminal:send'])
  for (const panel of manifest.contributes.panels) {
    const html = await readFile(join(packaged, panel.entry), 'utf8')
    const resources = [...html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="([^"]+)"/g)].map(match => match[1]!)
    assert.ok(resources.some(path => path.endsWith('.js')) && resources.some(path => path.endsWith('.css')))
    for (const path of resources) { assert.ok(path.startsWith('./assets/')); assert.ok((await readFile(join(packaged, path))).length > 0) }
  }
})

test('package listing ships repository metadata, MIT license and README with its local references', async () => {
  const manifest = JSON.parse(await readFile(join(packaged, 'orca-plugin.json'), 'utf8'))
  assert.equal(manifest.repository, 'https://github.com/dnslin/refra')
  assert.equal(manifest.homepage, manifest.repository)
  assert.equal(manifest.license, 'MIT')
  assert.equal(Object.hasOwn(manifest, 'publisher'), false)
  assert.equal(manifest.execution, 'trusted-worker')
  for (const name of ['README.md', 'LICENSE']) assert.deepEqual(await readFile(join(packaged, name)), await readFile(join(repo, name)), name)
  assert.match(await readFile(join(packaged, 'LICENSE'), 'utf8'), /^MIT License\r?\n/)
  const readme = await readFile(join(packaged, 'README.md'), 'utf8')
  for (const [, path] of readme.matchAll(/\[[^\]]*\]\(([^)\s#]+)(?:#[^)\s]*)?\)/g)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(path!)) continue
    assert.ok(!isAbsolute(path!))
    assert.ok((await readFile(join(packaged, path!))).length > 0, `Missing README reference: ${path}`)
  }
})

test('package listing media are complete static PNGs within the frozen asset and Orca limits', async () => {
  const manifest = JSON.parse(await readFile(join(packaged, 'orca-plugin.json'), 'utf8'))
  assert.equal(manifest.screenshots.length, 1)
  const images = [
    { path: manifest.icon, minWidth: 256, minHeight: 256, maxWidth: 256, maxHeight: 256, maxBytes: 256 * 1024 },
    { ...manifest.cover, minWidth: 1600, minHeight: 1000, maxWidth: 1600, maxHeight: 1000, maxBytes: 1024 * 1024 },
    ...manifest.screenshots.map((image: { path: string; alt: string }) => ({ ...image, minWidth: 1280, minHeight: 800, maxWidth: 2560, maxHeight: 1600, maxBytes: 1536 * 1024 })),
  ]
  let totalBytes = 0
  for (const image of images) {
    assert.ok(!isAbsolute(image.path) && image.path.startsWith('media/') && !image.path.split('/').includes('..'), image.path)
    if ('alt' in image) assert.ok(typeof image.alt === 'string' && image.alt.trim(), image.path)
    const bytes = await readFile(join(packaged, image.path))
    assert.deepEqual(bytes, await readFile(join(repo, image.path)), image.path)
    assert.ok(bytes.length <= image.maxBytes, image.path)
    totalBytes += bytes.length
    assert.deepEqual(bytes.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), image.path)
    assert.equal(bytes.toString('ascii', 12, 16), 'IHDR', image.path)
    assert.equal(bytes.readUInt32BE(8), 13, image.path)
    const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20)
    assert.ok(width >= image.minWidth && width <= image.maxWidth && height >= image.minHeight && height <= image.maxHeight, `${image.path}: ${width}x${height}`)
    let offset = 8, lastChunk = '', hasPixels = false
    while (offset < bytes.length) {
      assert.ok(offset + 12 <= bytes.length, image.path)
      const end = offset + 12 + bytes.readUInt32BE(offset)
      assert.ok(end <= bytes.length, image.path)
      const chunk = bytes.toString('ascii', offset + 4, offset + 8)
      assert.notEqual(chunk, 'acTL', `Animated PNG is not listing media: ${image.path}`)
      assert.equal(crc32(bytes.subarray(offset + 4, end - 4)), bytes.readUInt32BE(end - 4), image.path)
      if (chunk === 'IDAT') hasPixels = true
      lastChunk = chunk
      offset = end
    }
    assert.ok(hasPixels, image.path)
    assert.equal(lastChunk, 'IEND', image.path)
  }
  assert.ok(totalBytes <= 8 * 1024 * 1024)
})

test('packaged installer -> native client -> same Worker new configuration never reads or mutates the old project channel', { timeout: 30_000 }, async t => {
  const f = await fixture(t), before = await tree(f.project)
  const agentRoots = ['.codex', '.claude', '.orca', '.omp/agent', 'custom-codex', 'custom-claude'].map(path => join(f.home, path))
  for (const path of agentRoots) {
    await mkdir(join(path, 'skills/refra'), { recursive: true })
    await writeFile(join(path, 'skills/refra/SKILL.md'), 'user-owned Agent-specific skill')
  }
  f.env.CODEX_HOME = agentRoots[4]
  f.env.CLAUDE_CONFIG_DIR = agentRoots[5]
  const agentBefore = await Promise.all(agentRoots.map(tree))
  const homeBefore = await tree(f.home)
  await f.start()
  assert.equal((await f.request<{state:string}>('refra.integration.read')).state, 'approval_required')
  assert.equal((await f.request<{error:{code:string}}>('refra.configuration.read')).error.code, 'integration_required')
  await assert.rejects(readFile(f.calls), { code: 'ENOENT' })
  assert.deepEqual(await tree(f.home), homeBefore, 'Unapproved package activation must not publish files or persist identity/authorization')
  const installed = await install(f)
  assert.equal(installed.state, 'ready')
  const originalEntry = await f.entry()
  const empty = await f.request<{value:{revision:number;configuration:unknown;project:unknown}}>('refra.configuration.read')
  assert.equal(empty.value.revision, 0)
  assert.equal(empty.value.configuration, null, 'Old preparation key must not be read')
  const saved = await f.request<{ok:boolean;value:{revision:number}}>('refra.configuration.save', { project: empty.value.project, expectedRevision: 0, configuration: preparation })
  assert.equal(saved.ok, true)
  assert.equal(saved.value.revision, 1)
  const result = await f.native()
  assert.deepEqual(configuration(result).configuration, preparation)
  assert.equal(configuration(result).revision, 1)
  assert.deepEqual(await f.native('receipt', result.commandId), result)
  await f.request('refra.configuration.save', { project: empty.value.project, expectedRevision: 1, configuration: { ...preparation, topic: '第二版' } })
  assert.deepEqual(await f.core(result.commandId), result, 'Command replay must retain the first committed receipt')
  assert.equal(configuration(await f.native()).revision, 2)
  const runtime = await readApplicationRuntime(installed.application.metadataPath)
  const dirs = await applicationDirectories(runtime, { root: f.project, projectId: 'repo:fixture', workspaceId: 'fixture-workspace' })
  assert.ok(dirs)
  const { sqlite } = await probeSQLite()
  assert.ok(sqlite)
  const db = new sqlite.DatabaseSync(await regularDatabase(dirs.state), { readOnly: true })
  try { assert.equal(db.prepare('SELECT count(*) AS n FROM commands').get()?.n, 2); for (const table of ['meetings', 'binding', 'run_bootstraps']) assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n, 0) } finally { db.close() }
  await f.stop()
  const upgraded = join(f.root, "upgraded host's 新包")
  await cp(packaged, upgraded, { recursive: true })
  f.env.INTEGRATION_PACKAGE = upgraded
  await f.start()
  assert.deepEqual((await f.request<{application:unknown}>('refra.integration.read')).application, installed.application)
  const refreshed = await f.entry()
  assert.deepEqual(refreshed.clientArgv, [originalEntry.clientArgv[0], join(upgraded, 'host-cli.mjs'), '--application'])
  assert.deepEqual(refreshed.launcherArgv, [originalEntry.launcherArgv[0], join(upgraded, 'skill-client.mjs'), join(installed.application.installationRoot, 'entry.json')])
  assert.deepEqual(JSON.parse(await readFile(join(installed.application.installationRoot, 'entry.json'), 'utf8')), refreshed)
  assert.equal(configuration(await f.native()).revision, 2)
  await f.stop()
  await f.setStatus('runtime-B', 41002)
  f.env.INTEGRATION_GONE_PIDS = '[41001]'
  await f.start()
  assert.deepEqual((await f.request<{application:unknown}>('refra.integration.read')).application, installed.application)
  assert.equal(configuration(await f.native()).revision, 2)
  assert.equal((await f.request<{ok:boolean}>('refra.history.list')).ok, true)
  await f.stop()
  assert.deepEqual(await tree(f.project), before)
  assert.deepEqual(await Promise.all(agentRoots.map(tree)), agentBefore)
  assert.doesNotMatch(f.stderr(), /处理主持命令失败|扫描应用配置协议失败|SQLITE_NOTADB/)
  const trace = (await readFile(f.calls, 'utf8')).trim().split('\n').map(line => JSON.parse(line))
  assert.ok(trace.every(value => value.route === 'inherited-worker-route'))
})

test('active or unknown prior app prevents takeover and cannot enable any project fallback', { timeout: 15_000 }, async t => {
  const f = await fixture(t), before = await tree(f.project)
  await f.start(); const installed = await install(f); await f.stop()
  const entry = join(installed.application.installationRoot, 'entry.json'), original = await readFile(entry)
  await f.setStatus('runtime-B', 41002)
  for (const unknown of ['0', '1']) {
    f.env.INTEGRATION_PID_UNKNOWN = unknown
    await f.start()
    assert.equal((await f.request<{state:string}>('refra.integration.read')).state, 'unavailable')
    assert.equal((await f.request<{error:{code:string}}>('refra.configuration.read')).error.code, 'integration_unavailable')
    await f.stop()
    assert.deepEqual(await readFile(entry), original)
  }
  assert.deepEqual(await tree(f.project), before)
})

test('explicit removal disables only the application entry and does not delete project history or user edits', { timeout: 15_000 }, async t => {
  const f = await fixture(t), before = await tree(f.project)
  const modelState = join(f.home, 'model-state.json')
  await writeFile(modelState, JSON.stringify({ run: null }))
  f.env.INTEGRATION_MODEL_STATE = modelState
  await f.start()
  const installed = await install(f)
  const snapshot = await f.request('refra.configuration.read')
  assert.ok(snapshot.ok)
  assert.equal((await f.request('refra.configuration.save', { project: snapshot.value.project, expectedRevision: 0, configuration: preparation })).ok, true)
  const created = await f.launch(['create', '--revision', '1', '--request-id', 'retained-package-history'])
  assert.ok(created.result.ok && created.result.value.state === 'meeting', JSON.stringify(created))
  const meetingId = created.result.value.meetingId
  const closed = await f.launch(['close', '--meeting-id', meetingId])
  assert.ok(closed.result.ok && closed.result.value.state === 'closed', JSON.stringify(closed))
  const history = await f.request('refra.history.list')
  assert.ok(history.ok)
  assert.deepEqual(history.value.items.map(item => item.meetingId), [meetingId])
  const runtime = await readApplicationRuntime(installed.application.metadataPath)
  const dirs = await applicationDirectories(runtime, { root: f.project, projectId: 'repo:fixture', workspaceId: 'fixture-workspace' })
  assert.ok(dirs)
  await f.stop()
  const historyBefore = await tree(dirs.state)
  const identityBefore = await readFile(installed.application.metadataPath)
  await f.start()
  const skill = join(f.home, '.agents/skills/refra/SKILL.md')
  await writeFile(skill, 'user-owned edit')
  const notes = join(f.home, '.agents/skills/refra/notes.txt')
  await writeFile(notes, 'user-owned notes')
  const plan = await f.request<{planId:string}>('refra.integration.plan', { operation: 'remove' })
  const removed = await f.request<{preserved:string[];issues:unknown[]}>('refra.integration.remove', { planId: plan.planId })
  assert.ok(removed.preserved.includes(skill))
  assert.ok(removed.preserved.includes(notes))
  assert.deepEqual(removed.issues, [])
  assert.deepEqual(await readFile(installed.application.metadataPath), identityBefore)
  assert.equal((await f.request<{error:{code:string}}>('refra.configuration.read')).error.code, 'integration_required')
  await f.stop(); await f.start()
  assert.equal((await f.request<{state:string}>('refra.integration.read')).state, 'disabled')
  assert.equal(await readFile(skill, 'utf8'), 'user-owned edit')
  assert.equal(await readFile(notes, 'utf8'), 'user-owned notes')
  assert.deepEqual(await tree(dirs.state), historyBefore, 'Removal and disabled restart must retain the actual application SQLite history byte-for-byte')
  assert.deepEqual(await readApplicationRuntime(installed.application.metadataPath), runtime)
  assert.equal(JSON.parse(await readFile(modelState, 'utf8')).started ?? 0, 0, 'This lifecycle fixture must never launch a member')
  await f.stop(); assert.deepEqual(await tree(f.project), before)
})

async function configurationDelivery(f: PackagedFixture, t: TestContext, application: InstalledApplication['application']) {
  const runtime = await readApplicationRuntime(application.metadataPath)
  const dirs = await applicationDirectories(runtime, { root: f.project, projectId: 'repo:fixture', workspaceId: 'fixture-workspace' }, true)
  assert.ok(dirs)
  const controller = new AbortController()
  t.after(() => controller.abort())
  const notifications = watch(dirs.inbox, { signal: controller.signal })
  const delivered = (async () => {
    for await (const event of notifications) {
      if (typeof event.filename === 'string' && /^[A-Za-z0-9_-]+\.[0-9a-f]{64}\.json$/.test(event.filename)) {
        return { name: event.filename, command: JSON.parse(await readFile(join(dirs.inbox, event.filename), 'utf8')) as HostCommand }
      }
    }
    throw new Error('Configuration delivery watcher closed')
  })()
  const response = f.native()
  // RED may reject on the old erroneous receipt before the assertion; the test still observes that result when appropriate.
  void response.catch(() => {})
  const packet = await delivered
  controller.abort()
  return { ...packet, response, dirs, database: join(dirs.state, 'meetings.sqlite') }
}

for (const trigger of ['unavailable', 'disabled', 'authorization-loss'] as const) {
  test(`inactive ${trigger} leaves a genuine native configuration unknown until explicit same-ID recovery`, { timeout: 15_000 }, async t => {
    const f = await fixture(t, true)
    await f.start()
    const installed = await install(f)
    const snapshot = await f.request<{value:{project:unknown}}>('refra.configuration.read')
    assert.equal((await f.request<{ok:boolean}>('refra.configuration.save', { project: snapshot.value.project, expectedRevision: 0, configuration: preparation })).ok, true)
    const state = JSON.parse(await readFile(f.store, 'utf8'))
    if (trigger === 'unavailable') await rm(join(f.bin, 'node'))
    else {
      if (trigger === 'disabled') state['refra.integration.authorization.v1'].enabled = false
      else delete state['refra.integration.authorization.v1']
      await writeFile(f.store, JSON.stringify(state))
    }
    if (trigger === 'unavailable') await assert.rejects(f.request('refra.integration.plan', { operation: 'install' }), /node/)
    else await f.request('refra.integration.plan', { operation: 'install' })
    assert.equal((await f.request<{mode:string}>('refra.integration.read')).mode, 'inactive')
    const pending = await configurationDelivery(f, t, installed.application)
    const savedDatabase = await readFile(pending.database)
    await f.request('fixture.scan')
    assert.deepEqual(await readFile(pending.database), savedDatabase, 'An inactive consumer must not mutate the saved preparation database')
    assert.deepEqual(await readdir(pending.dirs.receipts), [])
    assert.deepEqual(await readdir(pending.dirs.inbox), [pending.name])
    if (trigger === 'unavailable') await symlink(process.execPath, join(f.bin, 'node'))
    const recovery = await f.request<{planId:string}>('refra.integration.plan', { operation: 'install' })
    assert.equal((await f.request<{mode:string}>('refra.integration.read')).mode, 'inactive', 'A read-only plan must not silently reactivate a failed or revoked integration')
    await f.request('fixture.scan')
    assert.deepEqual(await readFile(pending.database), savedDatabase, 'Planning must not mutate the saved preparation database')
    await f.request('refra.integration.apply', { planId: recovery.planId })
    await f.request('fixture.scan')
    const received = await pending.response
    assert.equal(received.commandId, pending.command.commandId)
    assert.deepEqual(configuration(received).configuration, preparation)
    assert.deepEqual(await f.native('receipt', received.commandId), received)
    assert.deepEqual(await readdir(pending.dirs.inbox), [])
    assert.deepEqual(await readdir(pending.dirs.receipts), [pending.name])
  })
}

test('successful planning preserves the ready consumer and queued configuration', { timeout: 10_000 }, async t => {
  const f = await fixture(t, true)
  await f.start()
  const installed = await install(f)
  const pending = await configurationDelivery(f, t, installed.application)
  await f.request('refra.integration.plan', { operation: 'install' })
  assert.equal((await f.request<{state:string}>('refra.integration.read')).state, 'ready')
  await f.request('fixture.scan')
  const result = await pending.response
  assert.equal(result.commandId, pending.command.commandId)
  assert.equal(result.result.ok, true)
})

test('deactivated packaged Worker never consumes a later valid application delivery', { timeout: 10_000 }, async t => {
  const f = await fixture(t, true)
  await f.start()
  const installed = await install(f)
  const runtime = await readApplicationRuntime(installed.application.metadataPath)
  const dirs = await applicationDirectories(runtime, { root: f.project, projectId: 'repo:fixture', workspaceId: 'fixture-workspace' }, true)
  assert.ok(dirs)
  const stopped = await f.request<{mode:string}>('fixture.deactivate')
  assert.equal(stopped.mode, 'inactive')
  const command: HostCommand = { protocolVersion: 1, commandId: 'after-dispose', issuedAt: Date.now(), actor: { root: f.project, projectId: 'repo:fixture', workspaceId: 'fixture-workspace', handle: 'term_fixture-host', incarnationId: 'instance-term_fixture-host' }, action: { operation: 'configuration' }, runtime: { installationId: runtime.installationId, profileId: runtime.profileId } }
  const name = deliveryName(command)
  await publishDelivery(dirs.inbox, name, command)
  assert.equal((await f.request<{callbacks:number}>('fixture.scan')).callbacks, 0)
  await assert.rejects(readFile(join(dirs.state, 'meetings.sqlite')), { code: 'ENOENT' })
  assert.deepEqual(await readdir(dirs.receipts), [])
  assert.deepEqual(await readdir(dirs.inbox), [name])
})
