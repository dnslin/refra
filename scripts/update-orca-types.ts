import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

// 只调用真实作者类型导出；不连接运行中的宿主或加载插件。
const cli = process.env.ORCA_CLI_COMMAND ?? (process.env.ORCA_DEV_REPO_ROOT ? 'orca-dev' : process.platform === 'linux' ? 'orca-ide' : 'orca')
execFileSync(cli, ['plugin', 'types', '.', '--json'], { stdio: 'inherit' })
const version = execFileSync(cli, ['--version'], { encoding: 'utf8' }).trim()
const source = resolve('.orca/types'), snapshot = resolve('types/orca')
for (const name of ['orca', 'orca-host', 'orca-frame', 'orca-worker', 'orca-services', 'orca-testing']) {
  await mkdir(join(snapshot, name), { recursive: true })
  await copyFile(join(source, name, 'index.d.ts'), join(snapshot, name, 'index.d.ts'))
}
await copyFile(join(source, 'tsconfig.json'), join(snapshot, 'tsconfig.json'))
await writeFile(join(snapshot, 'source.json'), JSON.stringify({
  version,
  command: 'orca plugin types . --json',
  source: `https://github.com/stablyai/orca/tree/v${version}/resources/plugins`,
}, null, 2) + '\n')
console.log(`Orca ${version} author types: types/orca`)
