import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { applicationDirectories } from '../../src/plugin/application-runtime.ts'
import type { ApplicationRuntime } from '../../src/plugin/application-runtime.ts'
import type { ProjectScope } from '../../src/plugin/meeting-store.ts'

export async function applicationState(t: TestContext, scope: ProjectScope) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'refra-domain-state-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const runtime: ApplicationRuntime = { version: 1, installationRoot: root, installationId: 'domain-install', profileId: 'domain-profile', metadataPath: join(root, 'application.json') }
  await writeFile(runtime.metadataPath, JSON.stringify({ version: 1, installationRoot: root, installationId: runtime.installationId, profileId: runtime.profileId }))
  const dirs = await applicationDirectories(runtime, { ...scope, projectId: `repo:${scope.projectId}` }, true)
  if (!dirs) throw new Error('Application domain state was not initialized')
  return { runtime, dirs }
}
