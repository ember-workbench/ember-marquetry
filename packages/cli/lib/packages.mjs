// The npm packages that the copies import: which ones the app misses, and how to install them.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/** `^1.2.3`, `~1.2.3` or `1.2.3` → [1, 2, 3]; anything else (workspace:, file:, a tag) → undefined. */
const baseVersion = range =>
  range
    .match(/^[\^~]?(\d+)\.(\d+)\.(\d+)$/)
    ?.slice(1)
    .map(Number)

const older = (a, b) => {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i]
  return false
}

/** True when both are plain ranges, and the one of the app is older. */
function isOlderRange(have, range) {
  const ours = baseVersion(range)
  const theirs = baseVersion(have)
  return Boolean(ours && theirs && older(theirs, ours))
}

/** The packages in the app's package.json, with their ranges. */
export function declaredPackages(cwd) {
  const app = existsSync(join(cwd, 'package.json'))
    ? JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'))
    : {}
  return { ...app.devDependencies, ...app.dependencies }
}

/** What to install: the missing packages, and @ember-marquetry/* when the app's range is older. */
export function neededSpecs(manifest, items, declared) {
  const needed = new Set(items.flatMap(name => manifest.items[name].dependencies))
  return [...needed].sort().flatMap(name => {
    const range = manifest.dependencies[name]
    const have = declared[name]
    if (have === undefined) return [`${name}@${range}`]
    // The range of each package is read, so one that is not text is an error for each package.
    const old = isOlderRange(have, range)
    return old && name.startsWith('@ember-marquetry/') ? [`${name}@${range}`] : []
  })
}

const LOCKFILES = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
  ['package-lock.json', 'npm'],
]

/**
 * The package manager the lockfile names, as shadcn picks it. The lockfile of a monorepo is in a
 * folder above the app. The search ends at the root of the Git repository.
 */
export function packageManager(cwd) {
  const found = LOCKFILES.find(([file]) => existsSync(join(cwd, file)))
  if (found) return found[1]
  const parent = dirname(cwd)
  return parent === cwd || existsSync(join(cwd, '.git')) ? 'npm' : packageManager(parent)
}

/**
 * How to run the install. Windows needs a shell to run `pnpm.cmd` and the like, and cmd.exe
 * treats a bare `^` as an escape, so `lucide@^0.474.0` would install exactly 0.474.0: quoted,
 * it stays a range.
 */
export function installCommand(pm, specs, platform = process.platform) {
  const windows = platform === 'win32'
  return {
    command: pm,
    args: [pm === 'npm' ? 'install' : 'add', ...(windows ? specs.map(spec => `"${spec}"`) : specs)],
    shell: windows,
  }
}

export function defaultInstall(pm, specs, cwd) {
  const { command, args, shell } = installCommand(pm, specs)
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', shell })
  if (result.status !== 0) throw new Error(`${pm} could not install ${specs.join(' ')}`)
}
