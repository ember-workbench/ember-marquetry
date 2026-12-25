// `ember-marquetry add` and `ember-marquetry list`: copy the Joinery components of Marquetry into an app, as
// shadcn's `add` does, with its flags. Updating is `add` again: --dry-run, --diff and --view
// look before anything is written, and --overwrite takes this version's files.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse, USAGE } from './args.mjs'
import { declaredPackages, defaultInstall, neededSpecs, packageManager } from './packages.mjs'
import { checkPicked, copiesPath, hash, planFiles, selectItems, UserError } from './plan.mjs'
import { preview } from './preview.mjs'

export { unifiedDiff } from './diff.mjs'
export { installCommand } from './packages.mjs'

const REGISTRY = join(dirname(fileURLToPath(import.meta.url)), '../registry')
const CONFIG = 'marquetry.json'

async function defaultConfirm(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    return /^y(es)?$/i.test((await rl.question(`${question} (y/N) `)).trim())
  } finally {
    rl.close()
  }
}

const readJson = file => JSON.parse(readFileSync(file, 'utf8'))

function planAdd({ options, manifest, registryDir, log, io }) {
  const cwd = resolve(io.cwd ?? process.cwd(), options.cwd ?? '.')
  const items = selectItems(manifest, options)
  const configFile = join(cwd, CONFIG)
  const config = existsSync(configFile) ? readJson(configFile) : null
  const path = copiesPath(cwd, options.path, config)
  const recorded = config?.files ?? {}
  const files = planFiles({ cwd, path, registryDir, recorded }, manifest, items)
  const declared = declaredPackages(cwd)
  const specs = neededSpecs(manifest, items, declared)
  checkPicked(files, options)
  const settings = { config, configFile, configName: CONFIG, path, recorded }
  return { ...settings, options, manifest, log, cwd, items, files, declared, specs }
}

/** True when `add` writes the file. It asks before it replaces a file that the user changed. */
async function mayWrite(f, options, { isTTY, confirm }) {
  if (f.status !== 'overwrite' || options.overwrite) return true
  if (!isTTY || options.yes) return false
  return confirm(`${f.shown} already exists and differs. Overwrite it?`)
}

async function writeCopies({ files, options }, terminal) {
  const written = []
  const skipped = []
  for (const f of files) {
    if (f.status === 'unchanged') continue
    if (!(await mayWrite(f, options, terminal))) {
      skipped.push(f)
      continue
    }
    mkdirSync(dirname(f.target), { recursive: true })
    writeFileSync(f.target, f.theirs)
    written.push(f)
  }
  return { written, skipped }
}

/** A skipped file keeps its old record, so it still counts as edited next time. */
function writeConfig({ files, recorded, path, configFile }, written) {
  const record = { ...recorded }
  for (const f of files)
    if (f.status === 'unchanged' || written.includes(f)) record[f.file] = hash(f.theirs)
  const sorted = Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)))
  writeFileSync(configFile, `${JSON.stringify({ path, files: sorted }, null, 2)}\n`)
}

function reportSkipped(log, skipped) {
  const plural = skipped.length === 1 ? '' : 's'
  log(`\nSkipped ${skipped.length} changed file${plural} (yours are kept):\n`)
  for (const f of skipped) log(`  ${f.shown}\n`)
  log('Compare with --diff <file>, then take this version with --overwrite.\n')
}

function reportCopies(log, { written, skipped }) {
  for (const f of written) log(`${f.status === 'create' ? 'Created' : 'Updated'} ${f.shown}\n`)
  if (skipped.length) reportSkipped(log, skipped)
  if (written.length === 0 && skipped.length === 0) log('Everything is up to date.\n')
}

/** What the copies need and `add` does not do. */
function reportSetup(log, declared) {
  if (!declared['@ember-joinery/ember']) {
    log(
      "\nThe copies render Joinery's components: import Joinery's CSS in your app " +
        '(https://ember-workbench.dev/ember-joinery/guide/getting-started/installation.md).\n',
    )
  }
  if (!declared.typescript) {
    log(
      '\nThe copies are TypeScript (.gts). Your app needs TypeScript and ' +
        '@babel/plugin-transform-typescript in its Babel config to build them.\n',
    )
  }
}

async function add(plan, terminal, install) {
  const { cwd, log, specs } = plan
  const copies = await writeCopies(plan, terminal)
  writeConfig(plan, copies.written)
  reportCopies(log, copies)
  if (specs.length) {
    const pm = packageManager(cwd)
    log(`\nInstalling ${specs.join(' ')} with ${pm}…\n`)
    install(pm, specs, cwd)
  }
  reportSetup(log, plan.declared)
}

/** The text of a command that needs no option: the help and the version. */
function information(command, manifest) {
  if (['--help', '-h', 'help'].includes(command)) return USAGE
  if (['--version', '-v'].includes(command)) return `${manifest.version}\n`
  return undefined
}

function parseOptions(argv) {
  try {
    return parse(argv)
  } catch (error) {
    throw new UserError(`${error.message}\n\n${USAGE}`)
  }
}

/** Everything the CLI touches outside the app's folder, with the defaults of a real run. */
function environment(io) {
  const {
    registryDir = REGISTRY,
    isTTY = Boolean(process.stdin.isTTY && process.stdout.isTTY),
    stdout = text => process.stdout.write(text),
    stderr = text => process.stderr.write(text),
    confirm = defaultConfirm,
    install = defaultInstall,
  } = io
  return { registryDir, isTTY, stdout, stderr, confirm, install }
}

async function runAdd(options, manifest, io, env) {
  const { registryDir, stdout, install } = env
  const log = options.silent ? () => {} : stdout
  const plan = planAdd({ options, manifest, registryDir, log, io })
  if (!preview(plan)) await add(plan, env, install)
}

/** Runs one command. Resolves to the exit code, or throws a `UserError`. */
async function runCommand([command, ...rest], io, env) {
  const { registryDir, stdout } = env
  const manifest = readJson(join(registryDir, 'manifest.json'))
  const text = information(command, manifest)
  if (text !== undefined) {
    stdout(text)
    return 0
  }
  const options = parseOptions(rest)
  if (!command || options.help) {
    stdout(USAGE)
    return command ? 0 : 1
  }
  if (command === 'list') {
    stdout(`${Object.keys(manifest.items).join('\n')}\n`)
    return 0
  }
  if (command !== 'add') throw new UserError(`Unknown command "${command}".\n\n${USAGE}`)
  await runAdd(options, manifest, io, env)
  return 0
}

/**
 * Runs the CLI. Everything it touches outside the app's folder comes in through `io`, so the
 * tests can drive it: where the registry is, the terminal, the prompt and the installer.
 * Resolves to the exit code.
 */
export async function run(argv, io = {}) {
  const env = environment(io)
  try {
    return await runCommand(argv, io, env)
  } catch (error) {
    if (!(error instanceof UserError)) throw error
    const { stderr } = env
    for (const message of error.messages) stderr(message)
    return 1
  }
}
