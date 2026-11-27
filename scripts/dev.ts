import { spawn } from 'node:child_process'
import { watch } from 'node:fs'

const rootInputs = new Set(['index.html', 'orca-plugin.json', 'vite.config.ts', 'tsconfig.json', 'package.json'])
let timer: NodeJS.Timeout | undefined
let building = false
let dirty = false
let stopping = false
let announced = false

function schedule() {
  dirty = true
  clearTimeout(timer)
  timer = setTimeout(rebuild, 100)
}

const watchers = [
  watch('src', { recursive: true }, schedule),
  watch('scripts', { recursive: true }, schedule),
  watch('.', (_event, file) => { if (file && rootInputs.has(file)) schedule() }),
]

function rebuild() {
  if (building || stopping) return
  building = true
  dirty = false
  const child = spawn('pnpm', ['run', 'build'], { stdio: 'inherit', shell: process.platform === 'win32' })
  child.once('error', error => { console.error(error.message) })
  child.once('close', status => {
    building = false
    if (status !== 0) console.error('构建未通过；等待下一次源码修改。')
    else if (!announced) {
      announced = true
      console.log('插件产物已就绪。经用户批准后，在另一终端运行 pnpm plugin:load；Orca 会观察 dist 的更新。')
    }
    if (dirty && !stopping) schedule()
  })
}

function close() {
  stopping = true
  clearTimeout(timer)
  for (const watcher of watchers) watcher.close()
}

process.once('SIGINT', close)
process.once('SIGTERM', close)
rebuild()
