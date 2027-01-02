// Checks on the hand-written site in docs/site: run with `pnpm test:scripts`. The page is HTML
// styled with Joinery's own CSS. These checks hold it to the repository: the sections link to
// themselves, each local link resolves, each `jn-` class is in Joinery's CSS, the hero plays a
// recording from recordings/, and the page is dark, with no axe violation, in each system scheme. The
// browser checks serve the page on the loopback interface and block every other request.
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'
import { after, before, describe, it } from 'node:test'
import { chromium } from 'playwright'
import { SITE_CSS_DIR, SITE_CSS_FILES, copySiteCss, joineryCssDir } from './site-css.mjs'
import { highlightPage } from './site-highlight.mjs'

const root = new URL('..', import.meta.url).pathname
const site = join(root, 'docs', 'site')
const html = readFileSync(join(site, 'index.html'), 'utf8')
const script = readFileSync(join(site, 'site.js'), 'utf8')
const sections = [...html.matchAll(/<section id="([^"]+)">([\s\S]*?)<\/section>/g)]
const section = id => sections.find(([, name]) => name === id)?.[2] ?? ''
/** The values of an attribute in some markup, without code blocks, whose text can look like one. */
const attributes = (text, name) =>
  [
    ...text
      .replace(/<pre(?:\s+data-lang="[\w-]+")?\s*>[\s\S]*?<\/pre>/g, '')
      .matchAll(new RegExp(`\\s${name}="([^"]*)"`, 'g')),
  ].map(match => match[1])
/** The text of an HTML fragment: no tags, and the entities that the page uses decoded. */
const textOf = fragment =>
  fragment
    .replace(/<[^>]+>/g, '')
    .replace(/&#x3C;|&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#x26;|&amp;/g, '&')
/** The code blocks of the page: each `<pre>` with its attributes and the body of its `<code>`. */
const codeBlocks = () =>
  [...html.matchAll(/<pre(\s[^>]*)?><code[^>]*>([\s\S]*?)<\/code><\/pre>/g)].map(
    ([, attrs = '', body]) => ({ attrs, body }),
  )

/** Each file under a folder, as paths relative to it. */
function filesIn(dir, prefix = '') {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory()
      ? filesIn(join(dir, entry.name), `${prefix}${entry.name}/`)
      : [`${prefix}${entry.name}`],
  )
}

// components/*.md (except the index) are generated on each build of the guide, and not committed.
const guidePages = new Set(
  filesIn(join(root, 'docs-app', 'app', 'templates')).filter(
    page => !page.startsWith('components/') || page === 'components/index.md',
  ),
)

const heroRecording = () =>
  JSON.parse(
    html.match(/<script type="application\/json" id="hero-recording">([\s\S]*?)<\/script>/)[1],
  )

describe('docs/site sections', () => {
  it('has each section of the plan, in its order', () => {
    assert.deepEqual(
      sections.map(([, id]) => id),
      [
        'why',
        'patterns',
        'catalog',
        'layout',
        'forms',
        'chat',
        'adapters',
        'safety',
        'tests',
        'install',
        'siblings',
      ],
    )
  })

  for (const [, id, body] of sections) {
    it(`#${id}: its heading links to itself, so it can be shared`, () => {
      const heading = body.match(/<h2[^>]*>([\s\S]*?)<\/h2>/)?.[1] ?? ''
      assert.match(heading, new RegExp(`<a[^>]*href="#${id}"`))
    })
  }

  it('links within the page only to ids it has', () => {
    const ids = new Set(attributes(html, 'id'))
    for (const href of attributes(html, 'href').filter(href => href.startsWith('#'))) {
      assert.ok(ids.has(href.slice(1)), `${href} is not on the page`)
    }
  })

  it('gives no two elements the same id', () => {
    const ids = attributes(html, 'id')
    assert.deepEqual(
      ids.filter((id, index) => ids.indexOf(id) !== index),
      [],
    )
  })

  it('names the siblings, as the Joinery site lists them', () => {
    const siblings = section('siblings')
    for (const url of [
      'https://ember-workbench.dev/ember-joinery/',
      'https://ember-workbench.dev/ember-formwright/',
      'https://ember-workbench.dev/switchyard/',
      'https://ember-workbench.dev/real-enums/',
      'https://ember-workbench.dev/harnessed/',
    ]) {
      assert.ok(siblings.includes(`href="${url}"`), url)
    }
  })

  it('names each published package in #install', () => {
    const install = section('install')
    const packages = readdirSync(join(root, 'packages'))
      .map(dir => join(root, 'packages', dir, 'package.json'))
      .filter(existsSync)
      .map(file => JSON.parse(readFileSync(file, 'utf8')))
      .filter(pkg => !pkg.private)
      .map(pkg => pkg.name)
    assert.ok(packages.length > 0)
    for (const name of packages) {
      assert.ok(install.includes(`<code>${name}</code>`), `${name} is not in #install`)
    }
  })
})

describe('docs/site links and files', () => {
  const local = [...attributes(html, 'href'), ...attributes(html, 'src')].filter(
    url => !/^(https?:|#|mailto:)/.test(url) && url !== './',
  )

  it('links the guide, the demo and the stories, which pages.yml builds into docs/site', () => {
    assert.ok(local.includes('guide/'))
    assert.ok(local.includes('demo/'))
    assert.ok(local.includes('stories/'))
    const pages = readFileSync(join(root, '.github', 'workflows', 'pages.yml'), 'utf8')
    assert.match(pages, /build: pnpm build:pages/)
    const { scripts } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
    assert.ok(scripts['build:pages'].split(' && ').includes('pnpm stories:build'))
  })

  it('links only guide pages that exist, and are not generated', () => {
    const guide = local.filter(url => url.startsWith('guide/') && url !== 'guide/')
    assert.ok(guide.length > 0)
    for (const url of guide) {
      const page = url.slice('guide/'.length).split('#')[0]
      assert.ok(guidePages.has(page), `${url}: no docs-app/app/templates/${page}`)
    }
  })

  it('loads files that are in docs/site, or that the Pages build puts there', () => {
    const built = url => /^(guide|demo|stories|joinery)\//.test(url)
    for (const url of local.filter(url => !built(url))) {
      assert.ok(existsSync(join(site, url)), `docs/site/${url} is missing`)
    }
  })

  it("loads Joinery's CSS from where `pnpm site:css` copies it, after site.css", () => {
    assert.equal(SITE_CSS_DIR, 'docs/site/joinery')
    assert.match(html, /<link rel="stylesheet" href="joinery\/tokens\.css" \/>/)
    assert.match(html, /<link rel="stylesheet" href="joinery\/joinery\.css" \/>/)
    assert.ok(html.indexOf('href="site.css"') < html.indexOf('href="joinery/tokens.css"'))
    assert.match(readFileSync(join(site, 'site.css'), 'utf8'), /^@layer site-base, joinery;$/m)
  })

  it('uses the logo of the guide, so the guide and the site match', () => {
    for (const file of ['logo.svg', 'favicon.svg']) {
      assert.equal(
        readFileSync(join(site, file), 'utf8'),
        readFileSync(join(root, 'docs-app', 'public', file), 'utf8'),
        file,
      )
    }
  })

  it("uses only the jn- classes that Joinery's CSS has", () => {
    const css = SITE_CSS_FILES.map(file => readFileSync(join(joineryCssDir(), file), 'utf8')).join(
      '\n',
    )
    const classes = new Set(
      [...attributes(html, 'class'), ...script.matchAll(/'(jn-[a-z0-9-]+)'/g)]
        .flatMap(value => (Array.isArray(value) ? [value[1]] : value.split(/\s+/)))
        .filter(name => name.startsWith('jn-')),
    )
    assert.ok(classes.size > 0)
    for (const name of classes)
      assert.ok(css.includes(`.${name}`), `${name} is not in Joinery's CSS`)
  })
})

describe('docs/site code blocks', () => {
  it('highlights each code block with Shiki in the page, so the page loads no highlighter', () => {
    // The stream of the hero is a picture that site.js types: it is not a code block.
    const blocks = codeBlocks().filter(({ attrs }) => !attrs.includes('aria-hidden="true"'))
    assert.equal(blocks.length, 6)
    for (const { attrs, body } of blocks) {
      assert.match(attrs, /^\s+data-lang="[\w-]+"\s*$/, 'each code block names its language')
      assert.match(body, /<span style="color:#[0-9a-fA-F]{6}[;"]/, textOf(body).slice(0, 40))
    }
  })

  it('is the page that `pnpm site:highlight` writes, so a changed block is highlighted again', async () => {
    assert.equal(await highlightPage(html), html, 'run pnpm site:highlight')
  })

  it('highlights a block from its text, and gives the same block when it runs again', async () => {
    const plain = '<pre data-lang="bash"><code>pnpm add a &amp;&amp; echo &lt;b&gt;</code></pre>'
    const once = await highlightPage(plain)
    assert.match(once, /^<pre data-lang="bash"><code><span class="line"><span style="color:#/)
    assert.equal(textOf(once), 'pnpm add a && echo <b>')
    assert.equal(await highlightPage(once), once)
    // Prettier can put the attribute of a long first line on a line of its own.
    const wrapped = once.replace('<pre data-lang="bash">', '<pre\n  data-lang="bash"\n>')
    assert.equal(await highlightPage(wrapped), wrapped)
    assert.equal(
      await highlightPage('<pre><code>plain</code></pre>'),
      '<pre><code>plain</code></pre>',
    )
  })
})

describe('docs/site hero', () => {
  it('plays recordings/charts.json, as it is in the repository', () => {
    const recording = JSON.parse(readFileSync(join(root, 'recordings', 'charts.json'), 'utf8'))
    assert.deepEqual(heroRecording(), { prompt: recording.prompt, chunks: recording.chunks })
  })

  it('has a renderer for each type in the recording', () => {
    const text = heroRecording()
      .chunks.map(chunk => chunk.text)
      .join('')
    const types = new Set([...text.matchAll(/"type":"([A-Za-z]+)"/g)].map(match => match[1]))
    assert.deepEqual([...types].sort(), ['BarChart', 'Card', 'PieChart', 'Stack'])
    for (const type of types) assert.match(script, new RegExp(`\\b${type}: `), type)
  })

  it('shows the install command, and does not say that Marquetry waits for Joinery 1.0', () => {
    assert.match(html, /pnpm add @ember-marquetry\/joinery @ember-marquetry\/ember/)
    assert.doesNotMatch(html, /after Joinery 1\.0/)
  })

  it('builds the page with DOM methods only: no HTML from a string', () => {
    assert.doesNotMatch(script, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/)
  })
})

describe('scripts/site-css.mjs', () => {
  function fakeSource() {
    const dir = mkdtempSync(join(tmpdir(), 'site-css-'))
    for (const file of ['tokens.css', 'joinery.css', 'index.js']) {
      writeFileSync(join(dir, file), `/* ${file} */`)
    }
    return dir
  }

  it('copies tokens.css and joinery.css into docs/site/joinery, and replaces what was there', () => {
    const repo = mkdtempSync(join(tmpdir(), 'site-repo-'))
    const out = join(repo, SITE_CSS_DIR)
    mkdirSync(out, { recursive: true })
    writeFileSync(join(out, 'gone.css'), '')
    const written = copySiteCss(repo, fakeSource())
    assert.deepEqual(written, ['docs/site/joinery/tokens.css', 'docs/site/joinery/joinery.css'])
    assert.deepEqual(readdirSync(out).sort(), ['joinery.css', 'tokens.css'])
    assert.equal(readFileSync(join(out, 'joinery.css'), 'utf8'), '/* joinery.css */')
  })

  it('fails, and says what to do, when the files are missing', () => {
    const repo = mkdtempSync(join(tmpdir(), 'site-repo-'))
    const empty = mkdtempSync(join(tmpdir(), 'site-css-'))
    assert.throws(() => copySiteCss(repo, empty), /tokens\.css is missing.*pnpm install/)
  })

  it("finds Joinery's CSS through the package exports", () => {
    for (const file of SITE_CSS_FILES) assert.ok(existsSync(join(joineryCssDir(), file)), file)
  })
})

// ---- in a browser ---------------------------------------------------------------------------

const TYPES = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
}

/** Serves docs/site, and Joinery's CSS at /joinery/, as `pnpm site:css` puts it there. */
function serveSite() {
  const server = createServer((request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname))
    const file = path.startsWith('/joinery/')
      ? join(joineryCssDir(), path.slice('/joinery/'.length))
      : join(site, path.endsWith('/') ? `${path}index.html` : path)
    if (!file.startsWith(site) && !file.startsWith(joineryCssDir())) return response.end()
    if (!existsSync(file)) {
      response.statusCode = 404
      return response.end()
    }
    response.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream')
    response.end(readFileSync(file))
  })
  return new Promise(resolve =>
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port })),
  )
}

const axeSource = readFileSync(
  createRequire(join(root, 'test-app', 'package.json')).resolve('axe-core/axe.min.js'),
  'utf8',
)

const FONT_HOSTS = new Set(['fonts.googleapis.com', 'fonts.gstatic.com'])
// The Ember Workbench header, footer and siblings load their gems from ember-workbench.dev.
const FOOTER_HOSTS = new Set(['ember-workbench.dev'])

describe('docs/site in a browser', () => {
  let browser
  let served

  before(async () => {
    served = await serveSite()
    // CI has Chrome, as for the Ember tests, so it downloads no browser.
    browser = await chromium.launch(process.env.CI ? { channel: 'chrome' } : {})
  })

  after(async () => {
    await browser?.close()
    served?.server.close()
  })

  /** Opens the page. Each request off the loopback interface is noted, then blocked. */
  async function open(options) {
    const context = await browser.newContext(options)
    const page = await context.newPage()
    const external = []
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.hostname === '127.0.0.1') return route.continue()
      external.push(url.hostname)
      return route.abort()
    })
    await page.goto(`http://127.0.0.1:${served.port}/`)
    return { context, page, external, errors }
  }

  async function audit(page) {
    await page.addScriptTag({ content: axeSource })
    const result = await page.evaluate(() =>
      globalThis.axe.run(globalThis.document, {
        runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'],
      }),
    )
    return result.violations.map(
      violation =>
        `${violation.id}: ${violation.nodes.map(node => node.target.join(' ')).join(', ')}`,
    )
  }

  for (const colorScheme of ['light', 'dark']) {
    it(`${colorScheme}: with reduced motion the hero shows the result at once, with no axe violation`, async () => {
      const { context, page, external, errors } = await open({
        colorScheme,
        reducedMotion: 'reduce',
      })
      assert.equal(
        await page.evaluate(() => globalThis.document.documentElement.classList.contains('dark')),
        true,
        'the page is dark in each scheme of the system',
      )
      assert.equal(await page.getAttribute('#hero-demo', 'data-state'), 'done')
      assert.equal(await page.locator('#hero-preview [data-element="visits-card"]').count(), 1)
      assert.deepEqual(await audit(page), [])
      assert.deepEqual(errors, [])
      assert.deepEqual(
        external.filter(host => !FONT_HOSTS.has(host) && !FOOTER_HOSTS.has(host)),
        [],
        'no request leaves the page, except the fonts and the gems of the Workbench',
      )
      await context.close()
    })

    it(`${colorScheme}: the hero types the prompt, then builds the charts from the stream`, async () => {
      const { context, page, errors } = await open({ colorScheme })
      assert.notEqual(await page.getAttribute('#hero-demo', 'data-state'), 'done')
      await page.waitForSelector('#hero-demo[data-state="done"]', { timeout: 10000 })
      const prompt = heroRecording().prompt
      assert.equal(await page.textContent('#hero-typed'), prompt)
      for (const id of ['page', 'visits-card', 'visits', 'browsers-card', 'browsers']) {
        assert.equal(await page.locator(`#hero-preview [data-element="${id}"]`).count(), 1, id)
      }
      assert.equal(await page.locator('#hero-preview svg[role="img"]').count(), 2)
      assert.deepEqual(await audit(page), [])
      assert.deepEqual(errors, [])
      await context.close()
    })
  }

  it('the header and the footer have the search control of the Workbench', async () => {
    const { context, page } = await open({ reducedMotion: 'reduce' })
    for (const part of ['.wb-header', '.wb-footer']) {
      assert.equal(await page.locator(`${part} [data-workbench-search]`).count(), 1, part)
    }
    await context.close()
  })

  it('the Copy button copies the install commands', async () => {
    const { context, page } = await open({
      reducedMotion: 'reduce',
      permissions: ['clipboard-read', 'clipboard-write'],
    })
    await page.click('[data-copy="install-code"]')
    await page.waitForFunction(
      () => globalThis.document.querySelector('[data-copy]').textContent === 'Copied',
    )
    const copied = await page.evaluate(() => globalThis.navigator.clipboard.readText())
    assert.match(copied, /^pnpm add @ember-marquetry\/core /)
    assert.match(copied, /pnpm add --save-dev @ember-marquetry\/test-support$/)
    await context.close()
  })
})
