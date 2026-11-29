import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

const dist = resolve('dist')
const read = (path) => readFileSync(resolve(dist, path), 'utf8')
const sitemap = read('sitemap.xml')
const urls = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => new URL(m[1]))
assert(urls.length > 0, 'Sitemap must contain pages')
assert.equal(new Set(urls.map(String)).size, urls.length, 'Duplicate sitemap URLs')
const titles = new Set()
const descriptions = new Set()
const reachable = new Set()
for (const url of urls) {
  const html = read(`${url.pathname.slice(1) || '.'}/index.html`)
  const head = html.split('</head>')[0]
  const title = head.match(/<title>(.*?)<\/title>/)?.[1]
  const description = head.match(/<meta name="description" content="([^"]*)"/g) ?? []
  assert(title && !titles.has(title), `${url}: missing or duplicate title`)
  titles.add(title)
  assert.equal(description.length, 1, `${url}: must have exactly one description`)
  assert(!descriptions.has(description[0]), `${url}: duplicate description`)
  descriptions.add(description[0])
  const canonicals = head.match(/<link rel="canonical"[^>]*>/g) ?? []
  assert.equal(canonicals.length, 1, `${url}: must have exactly one canonical`)
  assert(canonicals[0].includes(`href="${url}"`), `${url}: incorrect canonical`)
  assert(!/<meta[^>]+(?:noindex|nofollow)/i.test(head), `${url}: indexing blocked`)
  assert.equal((html.match(/<h1[\s>]/g) ?? []).length, 1, `${url}: expected one H1`)
  assert(html.includes('<main') && !html.includes('<div id="root"></div>'), `${url}: missing rendered content`)
  for (const match of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    const graph = JSON.parse(match[1])
    assert(graph['@context'] === 'https://schema.org', `${url}: invalid schema context`)
  }
  assert(html.includes('seo-site-jsonld') && html.includes('seo-page-jsonld'), `${url}: missing structured data`)
  for (const [, path] of html.matchAll(/(?:src|href)="(\/[^"#?]*)/g)) {
    if (path.startsWith('//')) continue
    const local = decodeURIComponent(path).split(/[?#]/)[0]
    assert(existsSync(resolve(dist, `.${local}`)) || existsSync(resolve(dist, `.${local}`, 'index.html')), `${url}: broken local resource ${local}`)
    reachable.add(local)
  }
}
for (const url of urls) assert(reachable.has(url.pathname), `${url}: no incoming crawlable link`)
const robots = read('robots.txt')
assert(!/Disallow:\s*\/\s*$/m.test(robots), 'Robots blocks crawling')
assert(robots.includes(`Sitemap: ${urls[0].origin}/sitemap.xml`), 'Incorrect sitemap in robots.txt')
const missing = read('404.html')
assert(missing.includes('content="noindex"'), '404 must be noindex')
assert(!missing.includes('rel="canonical"'), '404 must not canonicalize to homepage')
console.log(`SEO checks passed for ${urls.length} pages: rendered content, metadata, canonicals, schema, resources, internal links, sitemap, robots and 404.`)
