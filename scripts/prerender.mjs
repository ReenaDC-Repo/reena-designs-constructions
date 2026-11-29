/** Build complete static HTML pages with route-specific metadata and structured data. */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadRoutes } from './load-routes.mjs'
import { renderPages } from './render-pages.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dist = resolve(root, 'dist')
const shellPath = join(dist, 'index.html')

if (!existsSync(shellPath)) {
  console.error('prerender: dist/index.html not found — run `vite build` first.')
  process.exit(1)
}

const { ROUTES, routeGraph, siteGraph, canonicalUrl, keywordsFor, SITE_NAME, ORIGIN } = await loadRoutes()

/** Escapes a string for use inside an HTML attribute or text node. */
const esc = (s) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

const shell = readFileSync(shellPath, 'utf8')
const pages = await renderPages(ROUTES)

/**
 * Replaces a meta tag's content, or appends the tag if the shell has none.
 *
 * The Figma plugin injects `description`, `og:title` and `og:description` at
 * the end of the head with unquoted-ish formatting of its own, while the tags
 * written by hand in index.html are self-closed — so the pattern has to match
 * both shapes rather than assume one.
 */
function setMeta(html, attr, name, content) {
  const pattern = new RegExp(
    `(<meta\\s+${attr}=["']${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']\\s+content=["'])[^"']*(["']\\s*/?>)`,
    'i',
  )
  if (pattern.test(html)) return html.replace(pattern, `$1${esc(content)}$2`)
  return html.replace('</head>', `    <meta ${attr}="${name}" content="${esc(content)}" />\n  </head>`)
}

/** Replaces the href on a <link rel=…> (optionally narrowed by hreflang). */
function setLink(html, rel, href, hreflang) {
  const hreflangPart = hreflang ? `\\s+hreflang=["']${hreflang}["']` : ''
  const pattern = new RegExp(`(<link\\s+rel=["']${rel}["']${hreflangPart}\\s+href=["'])[^"']*(["'])`, 'i')
  if (pattern.test(html)) return html.replace(pattern, `$1${esc(href)}$2`)
  const tag = hreflang
    ? `<link rel="${rel}" hreflang="${hreflang}" href="${esc(href)}" />`
    : `<link rel="${rel}" href="${esc(href)}" />`
  return html.replace('</head>', `    ${tag}\n  </head>`)
}

/** JSON for a <script> body. `</` would end the element early. */
const jsonForScript = (value) => JSON.stringify(value).replace(/</g, '\\u003c')

/**
 * Replaces the body of the <script> with this id, or appends one to the head.
 */
function setJsonLd(html, id, value) {
  const tag = `<script type="application/ld+json" id="${id}">${jsonForScript(value)}</script>`
  const pattern = new RegExp(`<script[^>]*\\bid=["']${id}["'][^>]*>[\\s\\S]*?</script>`, 'i')
  if (pattern.test(html)) return html.replace(pattern, () => tag)
  return html.replace('</head>', `    ${tag}\n  </head>`)
}

function render(route) {
  const url = canonicalUrl(route.path)
  const title = route.title
  const image = route.images?.[0]?.src ?? `${ORIGIN}/og-share.png`

  let html = shell.replace(/<title>[\s\S]*?<\/title>/i, `<title>${esc(title)}</title>`)

  html = setMeta(html, 'name', 'description', route.description)
  if (process.env.GOOGLE_SITE_VERIFICATION) {
    html = setMeta(html, 'name', 'google-site-verification', process.env.GOOGLE_SITE_VERIFICATION)
  }
  const keywords = keywordsFor(route.path)
  if (keywords) html = setMeta(html, 'name', 'keywords', keywords)
  html = setMeta(html, 'property', 'og:title', title)
  html = setMeta(html, 'property', 'og:description', route.description)
  html = setMeta(html, 'property', 'og:url', url)
  html = setMeta(html, 'property', 'og:image', image)
  html = setMeta(html, 'name', 'twitter:title', title)
  html = setMeta(html, 'name', 'twitter:description', route.description)
  html = setMeta(html, 'name', 'twitter:image', image)

  html = setLink(html, 'canonical', url)
  html = setLink(html, 'alternate', url, 'en-IN')
  html = setLink(html, 'alternate', url, 'x-default')

  html = setJsonLd(html, 'seo-site-jsonld', siteGraph())
  html = setJsonLd(html, 'seo-page-jsonld', routeGraph(route))

  html = html.replace('<div id="root"></div>', () => `<div id="root">${pages.get(route.path)}</div>`)

  return html
}

let written = 0
for (const route of ROUTES) {
  const html = render(route)
  const outDir = route.path === '/' ? dist : join(dist, route.path)
  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(outDir, 'index.html'), html)
  written++
}

// dist/404.html — served with a real 404 status by Vercel for any path that
// has no shell. Without it the host's SPA fallback answered every bogus URL
// with 200 and the homepage head, which Search Console reports as soft 404s
// and duplicate copies of the homepage. Render the actual NotFound content.
{
  let html = shell.replace('<div id="root"></div>', () => `<div id="root">${pages.get("/404")}</div>`)
  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>Page not found | ${SITE_NAME.replace(/&/g, "&amp;")}</title>`)
  html = html.replace(/\s*<link rel="(?:canonical|alternate)"[^>]*>/g, '')
  html = html.replace(/\s*<script type="application\/ld\+json"[\s\S]*?<\/script>/g, '')
  html = html.replace(/<meta name="(?:robots|googlebot)"[^>]*>/g, '')
  html = html.replace('</head>', '    <meta name="robots" content="noindex" />\n  </head>')
  writeFileSync(join(dist, '404.html'), html)
}

console.log(`prerender — ${written} complete pages rendered into dist/ (+ 404.html)`)
