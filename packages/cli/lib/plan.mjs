// What `add` does, before it writes: which components, where the copies go, and the status of
// each file.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { basename, isAbsolute, join, posix, relative, resolve } from 'node:path'
import { DEFAULT_PATH, USAGE } from './args.mjs'
import { normalize } from './diff.mjs'

/** An error of the user: the CLI prints each message, and its exit code is 1. */
export class UserError extends Error {
  constructor(...messages) {
    super(messages.join(''))
    this.messages = messages
  }
}

/** What marquetry.json records of a copy: the hash of the text the CLI wrote. */
export const hash = text => createHash('sha256').update(normalize(text)).digest('hex')

/** Levenshtein distance, for "did you mean". */
function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0]
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const current = row[j]
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1))
      previous = current
    }
  }
  return row[b.length]
}

function unknownComponent(name, names) {
  const near = names.filter(n => distance(n, name) <= 2 || n.includes(name)).slice(0, 5)
  const suggestion = near.length ? ` Did you mean: ${near.join(', ')}?` : ''
  return new UserError(
    `Unknown component "${name}".${suggestion}\n`,
    'Run `ember-marquetry list` to see them all.\n',
  )
}

/** The components asked for and every component they import, in a stable order. */
export function selectItems(manifest, options) {
  if (!options.all && options.names.length === 0) {
    throw new UserError(`Name a component to add, or pass --all.\n\n${USAGE}`)
  }
  const names = Object.keys(manifest.items)
  const unknown = options.names.find(name => !Object.hasOwn(manifest.items, name))
  if (unknown !== undefined) throw unknownComponent(unknown, names)

  const wanted = new Set()
  const visit = name => {
    if (wanted.has(name)) return
    wanted.add(name)
    manifest.items[name].registryDependencies.forEach(visit)
  }
  ;(options.all ? names : options.names).forEach(visit)
  return [...wanted]
}

/** The folder of the copies, relative to the app: `--path`, marquetry.json's path or the default. */
export function copiesPath(cwd, asked, config) {
  if (config?.path && asked && posix.normalize(asked) !== posix.normalize(config.path)) {
    throw new UserError(
      `marquetry.json keeps the copies in ${config.path}. To move them, move the files and edit its "path".\n`,
    )
  }
  const path = asked ?? config?.path ?? DEFAULT_PATH
  if (isAbsolute(path) || relative(cwd, resolve(cwd, path)).startsWith('..')) {
    throw new UserError(
      `The copies' path must be inside the app, relative to it: "${path}" isn't.\n`,
    )
  }
  return path
}

/** `update`: the copy is what an earlier add wrote, untouched. `overwrite`: it was edited. */
function fileStatus(yours, theirs, recorded) {
  if (yours === null) return 'create'
  if (normalize(yours) === normalize(theirs)) return 'unchanged'
  return recorded === hash(yours) ? 'update' : 'overwrite'
}

/** Each file of the components: its text in this version, its text in the app, and its status. */
export function planFiles({ cwd, path, registryDir, recorded }, manifest, items) {
  return [...new Set(items.flatMap(name => manifest.items[name].files))].map(file => {
    const target = join(cwd, path, file)
    const theirs = readFileSync(join(registryDir, 'files', file), 'utf8')
    const yours = existsSync(target) ? readFileSync(target, 'utf8') : null
    const status = fileStatus(yours, theirs, recorded[file])
    return { file, shown: posix.join(path, file), target, theirs, yours, status }
  })
}

/** A path picks one file, by its path or its name, as shadcn's `--diff button.tsx` does. */
export function pickFiles(files, arg) {
  if (arg === true) return files
  const want = arg.replace(/\\/g, '/').replace(/^\.\//, '')
  return files.filter(f => f.file === want || f.shown === want || basename(f.file) === want)
}

/** Throws when `--diff` or `--view` names a file that the command does not copy. */
export function checkPicked(files, options) {
  for (const arg of [options.diff, options.view]) {
    if (arg && arg !== true && pickFiles(files, arg).length === 0) {
      const list = files.map(f => `  ${f.shown}\n`).join('')
      throw new UserError(`${arg} isn't one of the files this adds:\n${list}`)
    }
  }
}
