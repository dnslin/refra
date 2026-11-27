import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { WorkerIntegrationDependencies } from '../../src/plugin/worker-integration.ts'

export async function workerInstallation() {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'refra-config-install-')))
  const home = join(root, 'home'), bin = join(root, 'bin'), pkg = join(root, 'package')
  await Promise.all([mkdir(home), mkdir(bin), mkdir(pkg)])
  await symlink(process.execPath, join(bin, 'node'))
  const cli = join(bin, 'orca')
  const status = { ok: true, result: { target: { kind: 'local' }, app: { pid: process.pid, running: true }, runtime: { runtimeId: 'configuration-fixture', appVersion: '1.4.277', reachable: true } }, _meta: { runtimeId: 'configuration-fixture' } }
  const evidencePath = join(root, 'evidence.json')
  await writeFile(evidencePath, '{}')
  await writeFile(cli, `#!${process.execPath}\nimport assert from 'node:assert/strict'; import {readFileSync} from 'node:fs'; const args=process.argv.slice(2); assert.deepEqual(args.slice(-3),['--environment','local','--json']); const key=JSON.stringify(args.slice(0,-3)); const responses=JSON.parse(readFileSync(process.env.WORKER_FIXTURE_EVIDENCE,'utf8')); if(key===JSON.stringify(['status'])) console.log(${JSON.stringify(JSON.stringify(status))}); else { assert.ok(Object.hasOwn(responses,key),'Unexpected CLI: '+key); console.log(JSON.stringify({ok:true,result:responses[key]})); }\n`)
  await chmod(cli, 0o700)
  for (const name of ['worker.mjs', 'host-cli.mjs', 'skill-client.mjs', 'reminder-runner.mjs']) await writeFile(join(pkg, name), '// controlled resource fixture\n')
  await writeFile(join(pkg, 'refra-SKILL.md'), '---\nname: refra\ndescription: fixture\n---\nRead configuration only.\n')
  const dependencies: WorkerIntegrationDependencies = { env: { HOME: home, PATH: bin, ORCA_CLI_COMMAND: cli, WORKER_FIXTURE_EVIDENCE: evidencePath }, workerURL: pathToFileURL(join(pkg, 'worker.mjs')).href }
  return { dependencies, root, home, pkg, setEvidence: (responses: Record<string, unknown>) => writeFile(evidencePath, JSON.stringify(responses)), dispose: () => rm(root, { recursive: true, force: true }) }
}
