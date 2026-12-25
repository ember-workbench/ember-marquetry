import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildRegistry, imports, itemName } from '../lib/build-registry.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const joineryDir = join(root, 'packages/joinery')
const src = join(joineryDir, 'src')

function build(version, dir = joineryDir) {
  const out = mkdtempSync(join(tmpdir(), 'cli-registry-'))
  buildRegistry({ joineryDir: dir, outDir: out, version })
  return { out, manifest: JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8')) }
}

/** The `.gts` files under `components/`, at any depth. */
function componentFiles(dir = 'components') {
  return readdirSync(join(src, dir), { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory()
      ? componentFiles(posix.join(dir, entry.name))
      : entry.name.endsWith('.gts')
        ? [posix.join(dir, entry.name)]
        : [],
  )
}

test('every component file of @ember-marquetry/joinery is an item, at any depth', () => {
  const { manifest } = build('1.2.0')
  assert.deepEqual(Object.keys(manifest.items).sort(), componentFiles().map(itemName).sort())
})

test('an item lists its file, the files that it imports, and the components that it needs', () => {
  const { manifest } = build('1.2.0')
  const input = manifest.items.input
  assert.equal(input.files[0], 'components/inputs/input.gts')
  assert.ok(input.files.includes('catalog/inputs.ts'), 'the catalog group of the component')
  assert.ok(input.files.includes('helpers.ts'))
  assert.deepEqual(input.registryDependencies, ['control-field'])
  assert.ok(input.dependencies.includes('@ember-joinery/ember'))
  assert.ok(input.dependencies.includes('zod'))
})

test('every relative import is covered: by a file of the item or by one of its components', () => {
  const { out, manifest } = build('1.2.0')
  const componentPaths = new Map(componentFiles().map(file => [file, itemName(file)]))
  for (const [name, item] of Object.entries(manifest.items)) {
    const own = new Set(item.files)
    for (const file of item.files) {
      const source = readFileSync(join(out, 'files', file), 'utf8')
      for (const spec of imports(source).filter(spec => spec.startsWith('.'))) {
        const target = posix.join(posix.dirname(file), spec)
        const component = componentPaths.get(target)
        assert.ok(
          own.has(target) || (component && item.registryDependencies.includes(component)),
          `${name}: ${file} imports ${spec}, which the item does not cover`,
        )
      }
    }
    for (const dep of item.registryDependencies) assert.ok(manifest.items[dep], `${name}: ${dep}`)
  }
})

test('the copies are the package source, byte for byte', () => {
  const { out } = build('1.2.0')
  for (const file of ['components/inputs/input.gts', 'helpers.ts']) {
    assert.equal(
      readFileSync(join(out, 'files', file), 'utf8'),
      readFileSync(join(src, file), 'utf8'),
    )
  }
})

test('npm packages: Marquetry at this version, the rest at the ranges of the package', () => {
  const { manifest } = build('1.2.0')
  const pkg = JSON.parse(readFileSync(join(joineryDir, 'package.json'), 'utf8'))
  assert.equal(manifest.version, '1.2.0')
  assert.equal(manifest.dependencies['@ember-marquetry/core'], '^1.2.0')
  assert.equal(
    manifest.dependencies['@ember-joinery/ember'],
    pkg.peerDependencies['@ember-joinery/ember'],
  )
  assert.equal(manifest.dependencies.zod, pkg.dependencies.zod)
  for (const provided of ['ember-source', '@glimmer/component', '@ember-marquetry/test-support']) {
    assert.ok(!(provided in manifest.dependencies), provided)
  }
})

test('two component files with the same name are an error', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cli-joinery-'))
  mkdirSync(join(dir, 'src/components/a'), { recursive: true })
  mkdirSync(join(dir, 'src/components/b'), { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ version: '1.0.0', dependencies: {} }))
  writeFileSync(join(dir, 'src/components/a/card.gts'), '')
  writeFileSync(join(dir, 'src/components/b/card.gts'), '')
  assert.throws(() => build('1.0.0', dir), /Two components have the name "card"/)
})

test('the import scanner reads single and double quotes, and multi-line imports', () => {
  assert.deepEqual(
    imports(
      `import a from "./a.gts"\nimport {\n  b, // it's b\n} from '@x/y/z'\nexport * from './c.ts'\nimport './d.css'\n`,
    ),
    ['./a.gts', '@x/y/z', './c.ts', './d.css'],
  )
})

test('files that import each other, and a component that a helper imports back, are in the item once', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cli-joinery-'))
  mkdirSync(join(dir, 'src/components'), { recursive: true })
  const files = {
    'package.json': JSON.stringify({ version: '1.0.0', dependencies: { zod: '^4.0.0' } }),
    'src/components/a.gts': "import '../x.ts'\nimport './b.gts'\nimport 'other'\n",
    'src/components/b.gts': "import 'zod/v4'\n",
    'src/x.ts': "import './y.ts'\nimport './components/a.gts'\n",
    'src/y.ts': "import './x.ts'\n",
  }
  for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text)
  const { manifest } = build(undefined, dir)
  assert.deepEqual(manifest, {
    version: '1.0.0',
    dependencies: { zod: '^4.0.0' },
    items: {
      a: {
        files: ['components/a.gts', 'x.ts', 'y.ts'],
        registryDependencies: ['b'],
        dependencies: [],
      },
      b: { files: ['components/b.gts'], registryDependencies: [], dependencies: ['zod'] },
    },
  })
})
