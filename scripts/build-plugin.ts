import { copyFile, cp, mkdir, mkdtemp, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { build } from 'vite'
import { skillTemplate } from '../src/plugin/user-integration.ts'

const mode = process.argv[2]
if ((mode !== undefined && mode !== '--isolated') || process.argv.length > 3) throw new Error('Usage: node scripts/build-plugin.ts [--isolated]')
await mkdir(resolve('.orca'), { recursive: true })
const dist = mode ? await mkdtemp(resolve('.orca/refra-ordinary-')) : resolve('dist')
const stage = await mkdtemp(resolve('.orca/refra-build-'))
try {
  // Vite's root HTML entry produces browser JS and CSS.
  await build({ build: { outDir: stage, emptyOutDir: false } })
  // Shared Node chunks stay at the package root so import.meta.url sibling helper discovery remains valid.
  const entries = { worker: 'src/plugin/worker.ts', 'host-cli': 'src/plugin/host-cli.ts', 'skill-client': 'src/plugin/skill-client.ts', 'reminder-runner': 'src/plugin/reminder-runner.ts' }
  await build({ configFile: false, publicDir: false, build: {
    ssr: true, outDir: stage, emptyOutDir: false, target: 'node22',
    rolldownOptions: { input: entries, preserveEntrySignatures: 'strict', output: { entryFileNames: '[name].mjs', chunkFileNames: 'node-[name]-[hash].mjs' } },
  } })
  await writeFile(join(stage, 'refra-SKILL.md'), skillTemplate)
  for (const name of ['orca-plugin.json', 'README.md', 'LICENSE']) await copyFile(name, join(stage, name))
  const assets = await readdir(join(stage, 'assets'))
  const outputAssets = join(dist, 'assets')
  await mkdir(outputAssets, { recursive: true })
  for (const name of ['media', 'docs']) await cp(name, join(dist, name), { recursive: true })
  // Publish dependencies first so a rebuild never exposes a page pointing at missing assets.
  for (const asset of assets) await rename(join(stage, 'assets', asset), join(outputAssets, asset))
  const chunks = (await readdir(stage)).filter(name => name.startsWith('node-') && name.endsWith('.mjs'))
  for (const chunk of chunks) await rename(join(stage, chunk), join(dist, chunk))
  for (const entry of ['host-cli.mjs', 'skill-client.mjs', 'reminder-runner.mjs', 'refra-SKILL.md', 'worker.mjs', 'index.html', 'orca-plugin.json', 'README.md', 'LICENSE']) {
    await rename(join(stage, entry), join(dist, entry))
  }
  for (const obsolete of ['HOST.md', 'application-service.mjs']) await rm(join(dist, obsolete), { force: true })
  const included = new Set(assets)
  for (const old of await readdir(outputAssets)) {
    if (!included.has(old)) await rm(join(outputAssets, old))
  }
  for (const old of await readdir(dist)) {
    if (old.startsWith('node-') && old.endsWith('.mjs') && !chunks.includes(old)) await rm(join(dist, old))
  }
  console.log(`Orca plugin package: ${dist}`)
} catch (error) {
  if (mode) await rm(dist, { recursive: true, force: true })
  throw error
} finally {
  await rm(stage, { recursive: true, force: true })
}
