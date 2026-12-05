import { realpath } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadIntegrationResources } from './integration-resources.ts'
import type { ReminderRuntime } from './reminder-bridge.ts'

/** Discover an independent Node process and the installed package's reminder entry. */
export async function getReminderRuntime(workerURL: string, env: NodeJS.ProcessEnv = process.env): Promise<ReminderRuntime | undefined> {
  // terminal.create exposes a command string but no shell/argv; the reminder launcher currently requires POSIX exec.
  if (process.platform === 'win32') return undefined
  try {
    const resources = await loadIntegrationResources(workerURL, env)
    const runner = join(dirname(await realpath(fileURLToPath(workerURL))), 'reminder-runner.mjs')
    return { node: resources.node, cli: resources.cli, runner }
  } catch { return undefined }
}
