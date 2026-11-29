import { createServer } from 'vite'
import { readFileSync } from 'node:fs'

/** Use the app's real routes; resolve source image URLs to built assets. */
export async function renderPages(routes) {
  const manifest = JSON.parse(readFileSync(new URL('../dist/.vite/manifest.json', import.meta.url), 'utf8'))
  const assets = Object.entries(manifest)
    .filter(([source]) => !/\.[jt]sx?$/.test(source))
    .sort(([a], [b]) => b.length - a.length)
  const server = await createServer({
    mode: 'production',
    server: { middlewareMode: true, hmr: false, watch: null },
    appType: 'custom',
    optimizeDeps: { noDiscovery: true, include: [] },
    logLevel: 'error',
  })
  try {
    const { render } = await server.ssrLoadModule('/src/entry-server.tsx')
    const pages = new Map()
    for (const route of [...routes, { path: '/404' }]) {
      let html = await render(route.path)
      for (const [source, asset] of assets) {
        html = html.replaceAll(`/${source}`, `/${asset.file}`)
      }
      if (html.includes('/src/')) throw new Error(`Unresolved source asset in ${route.path}: ${html.slice(html.indexOf("/src/") - 80, html.indexOf("/src/") + 150)}`)
      pages.set(route.path, html)
    }
    return pages
  } finally {
    await server.close()
  }
}
