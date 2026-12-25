#!/usr/bin/env node
// Builds the registry that the CLI copies from: each registry component of
// @ember-marquetry/joinery (src/components/**/*.gts), the files that it imports, and
// manifest.json, which says what each component needs. The `build` and `prepack` scripts of
// the package run it, so the package holds the source of its own version. The registry is
// build output, and git ignores it.
//
//   node lib/build-registry.mjs   from packages/cli: reads ../joinery, writes ./registry
//
// manifest.json:
//
//   {
//     "version": "1.2.0",
//     "dependencies": { "@ember-joinery/ember": "^1.0.1", "zod": "^4.1.0" },
//     "items": {
//       "input": {
//         "files": ["components/inputs/input.gts", "catalog/inputs.ts", "helpers.ts"],
//         "registryDependencies": ["control-field"],   // components that it imports
//         "dependencies": ["@ember-joinery/ember"]     // npm packages that its files import
//       }
//     }
//   }
//
// Paths are relative to src/, and a copy keeps that layout, so relative imports stay valid.
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The package that an import specifier names: `@scope/name/sub` → `@scope/name`. */
const packageName = spec =>
  spec
    .split('/')
    .slice(0, spec.startsWith('@') ? 2 : 1)
    .join('/')

/** The specifiers of the static imports and re-exports of a module, in either kind of quotes. */
export const imports = source =>
  [
    // Without comments, whose quotes (`it's`) would end a match early. No specifier holds `//`.
    ...source
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\n]*/g, '')
      .matchAll(
        /^\s*(?:import|export)\b[^'"]*?\bfrom\s+(['"])([^'"]+)\1|^\s*import\s+(['"])([^'"]+)\3/gm,
      ),
  ].map(match => match[2] ?? match[4])

/** The packages that come with an Ember app, or that only tests use. A copy does not install them. */
const PROVIDED = new Set([
  'ember-source',
  '@glimmer/component',
  '@glimmer/tracking',
  '@ember/test-helpers',
  '@ember-marquetry/test-support',
  '@embroider/addon-shim',
  'decorator-transforms',
])

/** The `.gts` files under `components/`, as paths relative to `src`. */
function componentFiles(src, dir = 'components') {
  return readdirSync(join(src, dir), { withFileTypes: true }).flatMap(entry => {
    if (entry.isDirectory()) return componentFiles(src, posix.join(dir, entry.name))
    return entry.name.endsWith('.gts') ? [posix.join(dir, entry.name)] : []
  })
}

/** The item name of a component file: its file name with no extension. */
export const itemName = file => posix.basename(file, '.gts')

/**
 * The npm packages that a copy can import: the dependencies and the peer dependencies of
 * @ember-marquetry/joinery, with the packages of Marquetry at this version.
 */
function copyDependencies(pkg, version) {
  const dependencies = {}
  for (const [name, range] of Object.entries({ ...pkg.peerDependencies, ...pkg.dependencies })) {
    if (PROVIDED.has(name)) continue
    dependencies[name] = name.startsWith('@ember-marquetry/') ? `^${version}` : range
  }
  return dependencies
}

/** Each component file by its item name. */
function componentsByName(src) {
  const byName = new Map()
  for (const file of componentFiles(src).sort()) {
    const name = itemName(file)
    if (byName.has(name))
      throw new Error(`Two components have the name "${name}": ${byName.get(name)} and ${file}`)
    byName.set(name, file)
  }
  return byName
}

/** One item: the files of a component, the components and the packages that they import. */
function buildItem(name, { src, byName, dependencies }) {
  const own = []
  const components = new Set()
  const packages = new Set()

  /** Records an import. Gives the file when it is a file of this item. */
  const ownFile = (file, spec) => {
    if (!spec.startsWith('.')) {
      if (dependencies[packageName(spec)]) packages.add(packageName(spec))
      return undefined
    }
    const target = posix.join(posix.dirname(file), spec)
    const component = itemName(target)
    if (byName.get(component) !== target) return target
    if (component !== name) components.add(component)
    return undefined
  }
  const visit = file => {
    if (own.includes(file)) return
    own.push(file)
    for (const spec of imports(readFileSync(join(src, file), 'utf8'))) {
      const next = ownFile(file, spec)
      if (next) visit(next)
    }
  }
  visit(byName.get(name))
  return {
    files: own,
    registryDependencies: [...components].sort(),
    dependencies: [...packages].sort(),
  }
}

function writeRegistry(src, outDir, manifest) {
  rmSync(outDir, { recursive: true, force: true })
  for (const file of new Set(Object.values(manifest.items).flatMap(item => item.files))) {
    mkdirSync(dirname(join(outDir, 'files', file)), { recursive: true })
    cpSync(join(src, file), join(outDir, 'files', file))
  }
  writeFileSync(join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
}

export function buildRegistry({ joineryDir, outDir, version }) {
  const src = join(joineryDir, 'src')
  const pkg = JSON.parse(readFileSync(join(joineryDir, 'package.json'), 'utf8'))
  version ??= pkg.version
  const dependencies = copyDependencies(pkg, version)
  const byName = componentsByName(src)

  const items = {}
  for (const name of [...byName.keys()].sort((a, b) => a.localeCompare(b))) {
    items[name] = buildItem(name, { src, byName, dependencies })
  }

  const used = new Set(Object.values(items).flatMap(item => item.dependencies))
  const manifest = {
    version,
    dependencies: Object.fromEntries(
      Object.entries(dependencies).filter(([name]) => used.has(name)),
    ),
    items,
  }
  writeRegistry(src, outDir, manifest)
  return manifest
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const pkg = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const { version } = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8'))
  buildRegistry({ joineryDir: join(pkg, '../joinery'), outDir: join(pkg, 'registry'), version })
}
