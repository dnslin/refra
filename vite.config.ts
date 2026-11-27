import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  publicDir: false,
  build: { modulePreload: false },
  plugins: [{
    name: 'refra-panel-boundary',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const entry of Object.values(bundle)) {
        if (entry.type !== 'chunk') continue
        for (const id of [...Object.keys(entry.modules), ...entry.imports, ...entry.dynamicImports]) {
          if (/^(?:node:|__vite-browser-external)|\/src\/plugin\//.test(id)) {
            this.error(`Not a production panel dependency: ${id}`)
          }
        }
      }
    },
  }],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
})
