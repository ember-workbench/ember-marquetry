import { test } from 'node:test'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildRegistry } from '../lib/build-registry.mjs'
import { installCommand, run, unifiedDiff } from '../lib/cli.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const registryDir = mkdtempSync(join(tmpdir(), 'cli-registry-'))
buildRegistry({ joineryDir: join(root, 'packages/joinery'), outDir: registryDir, version: '1.2.0' })
const source = file => readFileSync(join(registryDir, 'files', file), 'utf8')

/** A throwaway app: a package.json with these dependencies, and a pnpm lockfile. */
function app(dependencies = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'cli-app-'))
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ name: 'my-app', dependencies }))
  writeFileSync(join(cwd, 'pnpm-lock.yaml'), '')
  return cwd
}

/** Runs the CLI in `cwd`, collecting what it prints and what it installs. */
async function cli(cwd, args, { isTTY = false, answer = false } = {}) {
  const out = []
  const installs = []
  const questions = []
  const code = await run(args, {
    cwd,
    registryDir,
    isTTY,
    stdout: text => out.push(text),
    stderr: text => out.push(text),
    confirm: async question => (questions.push(question), answer),
    install: (pm, specs, dir) => installs.push({ pm, specs, dir }),
  })
  return { code, output: out.join(''), installs, questions }
}

const target = (cwd, file) => join(cwd, 'app/marquetry', file)

test('add copies the component, the components it imports and the files it imports', async () => {
  const cwd = app()
  const { code } = await cli(cwd, ['add', 'input'])
  assert.equal(code, 0)
  for (const file of [
    'components/inputs/input.gts',
    'components/inputs/control-field.gts',
    'helpers.ts',
  ]) {
    assert.equal(readFileSync(target(cwd, file), 'utf8'), source(file), file)
  }
})

test('add installs the npm packages the copies need with the lockfile’s package manager', async () => {
  const cwd = app()
  const { installs } = await cli(cwd, ['add', 'input'])
  assert.deepEqual(installs, [
    {
      pm: 'pnpm',
      specs: [
        '@ember-joinery/ember@^1.0.1',
        '@ember-marquetry/core@^1.2.0',
        '@ember-marquetry/ember@^1.2.0',
        'lucide@^0.474.0',
        'zod@^4.1.0',
      ],
      dir: cwd,
    },
  ])
})

test('add installs nothing the app already has, and leaves workspace and file specs alone', async () => {
  const cwd = app({
    '@ember-joinery/ember': 'file:../joinery',
    '@ember-marquetry/core': 'workspace:*',
    '@ember-marquetry/ember': 'workspace:*',
    lucide: '^0.400.0',
    zod: '^4.0.0',
  })
  const { installs } = await cli(cwd, ['add', 'input'])
  assert.deepEqual(installs, [])
})

test('an update bumps @ember-marquetry packages when the app’s range is older', async () => {
  const others = {
    '@ember-joinery/ember': '^1.0.0',
    'ember-modifier': '^4.3.0',
    lucide: '^0.474.0',
    zod: '^4.1.0',
  }
  const older = app({
    ...others,
    '@ember-marquetry/core': '^1.0.0',
    '@ember-marquetry/ember': '^1.2.0',
  })
  assert.deepEqual((await cli(older, ['add', 'button'])).installs[0].specs, [
    '@ember-marquetry/core@^1.2.0',
  ])
  const newer = app({
    ...others,
    '@ember-marquetry/core': '^1.3.0',
    '@ember-marquetry/ember': '^1.2.0',
  })
  assert.deepEqual((await cli(newer, ['add', 'button'])).installs, [])
})

test('the first add writes marquetry.json, and later runs read its path', async () => {
  const cwd = app()
  await cli(cwd, ['add', 'button', '--path', 'app/ui'])
  assert.deepEqual(JSON.parse(readFileSync(join(cwd, 'marquetry.json'), 'utf8')).path, 'app/ui')
  assert.ok(existsSync(join(cwd, 'app/ui/components/inputs/button.gts')))
  await cli(cwd, ['add', 'badge'])
  assert.ok(existsSync(join(cwd, 'app/ui/components/display/badge.gts')))
})

test('a file identical to this version’s is left alone, and not reported', async () => {
  const cwd = app()
  await cli(cwd, ['add', 'button'])
  const { output, questions } = await cli(cwd, ['add', 'button'], { isTTY: true })
  assert.deepEqual(questions, [])
  assert.doesNotMatch(output, /skipped/i)
})

test('a changed file prompts in a terminal, and is overwritten on yes', async () => {
  const cwd = app()
  await cli(cwd, ['add', 'button'])
  writeFileSync(target(cwd, 'components/inputs/button.gts'), 'mine\n')
  const { questions } = await cli(cwd, ['add', 'button'], { isTTY: true, answer: true })
  assert.equal(questions.length, 1)
  assert.match(questions[0], /button\.gts already exists/)
  assert.equal(
    readFileSync(target(cwd, 'components/inputs/button.gts'), 'utf8'),
    source('components/inputs/button.gts'),
  )
})

test('a changed file is kept on no, under --yes, and without a terminal, and the skip is reported', async () => {
  for (const [args, options] of [
    [['add', 'button'], { isTTY: true, answer: false }],
    [['add', 'button', '--yes'], { isTTY: true }],
    [['add', 'button', '-y'], { isTTY: true }],
    [['add', 'button'], { isTTY: false }],
  ]) {
    const cwd = app()
    await cli(cwd, ['add', 'button'])
    writeFileSync(target(cwd, 'components/inputs/button.gts'), 'mine\n')
    const { output, questions } = await cli(cwd, args, options)
    assert.equal(
      readFileSync(target(cwd, 'components/inputs/button.gts'), 'utf8'),
      'mine\n',
      args.join(' '),
    )
    assert.match(output, /Skipped.*button\.gts/s, args.join(' '))
    if (!options.answer && args.length > 2) assert.deepEqual(questions, [])
  }
})

test('--overwrite (-o) replaces changed files without asking', async () => {
  for (const flag of ['--overwrite', '-o']) {
    const cwd = app()
    await cli(cwd, ['add', 'button'])
    writeFileSync(target(cwd, 'components/inputs/button.gts'), 'mine\n')
    const { questions } = await cli(cwd, ['add', 'button', flag], { isTTY: true })
    assert.deepEqual(questions, [])
    assert.equal(
      readFileSync(target(cwd, 'components/inputs/button.gts'), 'utf8'),
      source('components/inputs/button.gts'),
    )
  }
})

test('--dry-run lists what would happen and writes nothing', async () => {
  const cwd = app()
  const { output, installs } = await cli(cwd, ['add', 'input', '--dry-run'])
  assert.match(output, /create.*components\/inputs\/input\.gts/)
  assert.match(output, /@ember-marquetry\/core@\^1\.2\.0/)
  assert.deepEqual(installs, [])
  assert.ok(!existsSync(join(cwd, 'app')))
  assert.ok(!existsSync(join(cwd, 'marquetry.json')))
})

test('--dry-run marks each file create, overwrite or unchanged', async () => {
  const cwd = app()
  await cli(cwd, ['add', 'input'])
  writeFileSync(target(cwd, 'components/inputs/control-field.gts'), 'mine\n')
  const { output } = await cli(cwd, ['add', 'input', '--dry-run'])
  assert.match(output, /overwrite.*components\/inputs\/control-field\.gts/)
  assert.match(output, /unchanged.*components\/inputs\/input\.gts/)
})

test('--diff shows each changed file against this version, and writes nothing', async () => {
  const cwd = app()
  await cli(cwd, ['add', 'input'])
  const mine = `${source('components/inputs/control-field.gts')}// mine\n`
  writeFileSync(target(cwd, 'components/inputs/control-field.gts'), mine)
  const { output } = await cli(cwd, ['add', 'input', '--diff'])
  assert.match(output, /--- .*components\/inputs\/control-field\.gts/)
  assert.doesNotMatch(output, /--- .*components\/inputs\/input\.gts/)
  assert.equal(readFileSync(target(cwd, 'components/inputs/control-field.gts'), 'utf8'), mine)
})

test('--diff <path> shows only that file', async () => {
  const cwd = app()
  await cli(cwd, ['add', 'input'])
  writeFileSync(target(cwd, 'components/inputs/control-field.gts'), 'mine\n')
  writeFileSync(target(cwd, 'helpers.ts'), 'mine\n')
  const { output } = await cli(cwd, ['add', 'input', '--diff', 'helpers.ts'])
  assert.match(output, /helpers\.ts/)
  assert.doesNotMatch(output, /components\/inputs\/control-field\.gts/)
})

test('--diff without a path shows at most the first 5 files', async () => {
  const cwd = app()
  const { output } = await cli(cwd, ['add', '--all', '--diff'])
  assert.equal(output.match(/^--- /gm).length, 5)
  assert.match(output, /… and \d+ more changed files\. Name one: --diff <file>\.\n$/)
})

test('--view prints this version’s files, or the one named, and writes nothing', async () => {
  const cwd = app()
  const { output } = await cli(cwd, ['add', 'input', '--view', 'input.gts'])
  assert.ok(output.includes(source('components/inputs/input.gts')))
  assert.ok(!output.includes(source('components/inputs/control-field.gts')))
  assert.ok(!existsSync(join(cwd, 'app')))
})

test('--all (-a) adds every component', async () => {
  const cwd = app()
  await cli(cwd, ['add', '-a'])
  assert.ok(existsSync(target(cwd, 'components/inputs/slider.gts')))
  assert.ok(existsSync(target(cwd, 'components/stack.gts')))
})

test('--cwd (-c) runs in another folder', async () => {
  const cwd = app()
  await cli(tmpdir(), ['add', 'badge', '-c', cwd])
  assert.ok(existsSync(target(cwd, 'components/display/badge.gts')))
})

test('--silent (-s) prints nothing', async () => {
  const { output } = await cli(app(), ['add', 'badge', '-s'])
  assert.equal(output, '')
})

test('an unknown component is an error that suggests the near names', async () => {
  const cwd = app()
  const { code, output } = await cli(cwd, ['add', 'dialgo'])
  assert.equal(code, 1)
  assert.match(output, /Unknown component "dialgo"/)
  assert.match(output, /dialog/)
  assert.ok(!existsSync(join(cwd, 'app')))
})

test('a name of an Object.prototype key is an unknown component, not a crash', async () => {
  for (const name of ['constructor', '__proto__', 'toString']) {
    const { code, output } = await cli(app(), ['add', name])
    assert.equal(code, 1)
    assert.match(output, new RegExp(`Unknown component "${name}"`))
  }
})

test('add with no names and no --all is an error', async () => {
  const { code, output } = await cli(app(), ['add'])
  assert.equal(code, 1)
  assert.match(output, /Name a component/)
})

test('list prints every component', async () => {
  const { code, output } = await cli(app(), ['list'])
  assert.equal(code, 0)
  assert.match(output, /^dialog$/m)
  assert.match(output, /^button$/m)
})

test('an app without TypeScript gets a warning: the copies are .gts', async () => {
  const { output } = await cli(app(), ['add', 'badge'])
  assert.match(output, /TypeScript/)
  const ts = app({ typescript: '^5.0.0' })
  assert.doesNotMatch((await cli(ts, ['add', 'badge'])).output, /TypeScript/)
})

test('unifiedDiff gives hunks with three lines of context', () => {
  const before = 'a\nb\nc\nd\ne\nf\ng\nh\n'
  const after = 'a\nb\nc\nd\nE\nf\ng\nh\n'
  assert.equal(
    unifiedDiff('x', before, after),
    '--- x (yours)\n+++ x (new)\n@@ -2,7 +2,7 @@\n b\n c\n d\n-e\n+E\n f\n g\n h\n',
  )
  assert.equal(unifiedDiff('x', before, before), '')
})

test('a path outside the app is an error, and nothing is written', async () => {
  for (const args of [
    ['add', 'badge', '--path', '../outside'],
    ['add', 'badge', '-p', '/tmp/elsewhere/..'],
  ]) {
    const cwd = app()
    const { code, output } = await cli(cwd, args)
    assert.equal(code, 1, args.join(' '))
    assert.match(output, /inside the app/)
    assert.ok(!existsSync(join(cwd, 'marquetry.json')))
  }
  const cwd = app()
  writeFileSync(join(cwd, 'marquetry.json'), JSON.stringify({ path: '../../..' }))
  const { code } = await cli(cwd, ['add', 'badge'])
  assert.equal(code, 1)
})

test('the install command quotes its specs for cmd.exe, which eats a bare ^', () => {
  assert.deepEqual(installCommand('pnpm', ['lucide@^0.474.0'], 'darwin'), {
    command: 'pnpm',
    args: ['add', 'lucide@^0.474.0'],
    shell: false,
  })
  assert.deepEqual(installCommand('npm', ['lucide@^0.474.0'], 'win32'), {
    command: 'npm',
    args: ['install', '"lucide@^0.474.0"'],
    shell: true,
  })
})

test('--help, -h and help print the usage; --version and -v print the version', async () => {
  for (const flag of ['--help', '-h', 'help']) {
    const { code, output } = await cli(app(), [flag])
    assert.equal(code, 0, flag)
    assert.match(output, /Usage: ember-marquetry add/, flag)
  }
  for (const flag of ['--version', '-v']) {
    const { code, output } = await cli(app(), [flag])
    assert.equal(code, 0, flag)
    assert.equal(output, '1.2.0\n', flag)
  }
})

test('marquetry.json records what each copy was, so an untouched old copy updates without asking', async () => {
  const cwd = app()
  await cli(cwd, ['add', 'button'])
  const config = JSON.parse(readFileSync(join(cwd, 'marquetry.json'), 'utf8'))
  assert.match(config.files['components/inputs/button.gts'], /^[0-9a-f]{64}$/)
  // An older version wrote it, and the user never touched it.
  writeFileSync(target(cwd, 'components/inputs/button.gts'), 'old\n')
  config.files['components/inputs/button.gts'] = createHash('sha256').update('old\n').digest('hex')
  writeFileSync(join(cwd, 'marquetry.json'), JSON.stringify(config))
  const { questions, output } = await cli(cwd, ['add', 'button', '--yes'], { isTTY: true })
  assert.deepEqual(questions, [])
  assert.match(output, /Updated .*button\.gts/)
  assert.equal(
    readFileSync(target(cwd, 'components/inputs/button.gts'), 'utf8'),
    source('components/inputs/button.gts'),
  )
  const dry = await cli(cwd, ['add', 'button', '--dry-run'])
  assert.match(dry.output, /unchanged.*button\.gts/)
})

test('--dry-run tells an untouched old copy (update) from an edited one (overwrite)', async () => {
  const cwd = app()
  await cli(cwd, ['add', 'input'])
  const config = JSON.parse(readFileSync(join(cwd, 'marquetry.json'), 'utf8'))
  writeFileSync(target(cwd, 'helpers.ts'), 'old\n')
  config.files['helpers.ts'] = createHash('sha256').update('old\n').digest('hex')
  writeFileSync(join(cwd, 'marquetry.json'), JSON.stringify(config))
  writeFileSync(target(cwd, 'components/inputs/control-field.gts'), 'mine\n')
  const { output } = await cli(cwd, ['add', 'input', '--dry-run'])
  assert.match(output, /update.*helpers\.ts/)
  assert.match(output, /overwrite.*components\/inputs\/control-field\.gts/)
})

test('a skipped file keeps its record, so it still counts as edited next time', async () => {
  const cwd = app()
  await cli(cwd, ['add', 'button'])
  writeFileSync(target(cwd, 'components/inputs/button.gts'), 'mine\n')
  await cli(cwd, ['add', 'button', '--yes'])
  const { questions } = await cli(cwd, ['add', 'button'], { isTTY: true })
  assert.equal(questions.length, 1)
})

test('--path that differs from marquetry.json’s is an error', async () => {
  const cwd = app()
  await cli(cwd, ['add', 'badge'])
  const { code, output } = await cli(cwd, ['add', 'badge', '--path', 'app/ui'])
  assert.equal(code, 1)
  assert.match(output, /marquetry\.json/)
  assert.ok(!existsSync(join(cwd, 'app/ui')))
  assert.equal((await cli(cwd, ['add', 'badge', '--path', 'app/marquetry'])).code, 0)
})

test('--diff and --view: a file the command doesn’t copy is an error; ./ and \\ are accepted', async () => {
  const cwd = app()
  for (const flag of ['--diff', '--view']) {
    const { code, output } = await cli(cwd, ['add', 'input', flag, 'nosuch.gts'])
    assert.equal(code, 1, flag)
    assert.match(output, /nosuch\.gts isn't one of the files/, flag)
  }
  await cli(cwd, ['add', 'input'])
  writeFileSync(target(cwd, 'components/inputs/control-field.gts'), 'mine\n')
  for (const arg of [
    './components/inputs/control-field.gts',
    'components\\inputs\\control-field.gts',
    'app/marquetry/components/inputs/control-field.gts',
  ]) {
    const { code, output } = await cli(cwd, ['add', 'input', '--diff', arg])
    assert.equal(code, 0, arg)
    assert.match(output, /--- app\/marquetry\/components\/inputs\/control-field\.gts/, arg)
  }
})

test('line endings and a missing final newline aren’t changes', async () => {
  const cwd = app()
  await cli(cwd, ['add', 'button'])
  const file = target(cwd, 'components/inputs/button.gts')
  writeFileSync(file, source('components/inputs/button.gts').replace(/\n/g, '\r\n'))
  assert.match((await cli(cwd, ['add', 'button', '--dry-run'])).output, /unchanged/)
  writeFileSync(file, source('components/inputs/button.gts').replace(/\n$/, ''))
  assert.match((await cli(cwd, ['add', 'button', '--dry-run'])).output, /unchanged/)
  assert.equal(unifiedDiff('x', 'a\nb', 'a\nb\n'), '')
  assert.equal(unifiedDiff('x', 'a\r\nb\r\n', 'a\nb\n'), '')
})

test('a new file’s diff starts its hunk at -0,0, as patch and git apply expect', () => {
  assert.match(unifiedDiff('x', '', 'a\nb\n'), /^@@ -0,0 \+1,2 @@$/m)
})

test('an app without @ember-joinery/ember is told it needs it for the CSS', async () => {
  assert.match((await cli(app(), ['add', 'badge'])).output, /@ember-joinery\/ember.*CSS/s)
  const withEmber = app({ '@ember-joinery/ember': '^1.2.0', typescript: '^5.0.0' })
  assert.doesNotMatch((await cli(withEmber, ['add', 'badge'])).output, /@ember-joinery\/ember/)
})

test('an option that needs a value does not take the next option as its value', async () => {
  for (const flag of ['--path', '-p', '--cwd', '-c']) {
    const cwd = app()
    const { code, output } = await cli(cwd, ['add', 'badge', flag, '--dry-run'])
    assert.equal(code, 1, flag)
    assert.match(output, new RegExp(`^${flag} needs a value`), flag)
    assert.ok(!existsSync(join(cwd, 'marquetry.json')), flag)
  }
})

test('--path works with a marquetry.json that has no path', async () => {
  const cwd = app()
  writeFileSync(join(cwd, 'marquetry.json'), '{}')
  assert.equal((await cli(cwd, ['add', 'badge', '--path', 'app/ui'])).code, 0)
  assert.ok(existsSync(join(cwd, 'app/ui/components/display/badge.gts')))
  assert.equal(JSON.parse(readFileSync(join(cwd, 'marquetry.json'), 'utf8')).path, 'app/ui')
})

test('an app in a monorepo uses the lockfile of the nearest folder above it', async () => {
  const pm = async (root, files) => {
    const cwd = join(root, 'apps/web')
    mkdirSync(cwd, { recursive: true })
    for (const file of files) {
      mkdirSync(dirname(join(root, file)), { recursive: true })
      writeFileSync(join(root, file), '{}')
    }
    return (await cli(cwd, ['add', 'badge'])).installs[0].pm
  }
  const folder = () => mkdtempSync(join(tmpdir(), 'cli-mono-'))
  assert.equal(await pm(folder(), ['pnpm-lock.yaml']), 'pnpm')
  assert.equal(await pm(folder(), ['yarn.lock']), 'yarn')
  assert.equal(await pm(folder(), ['pnpm-lock.yaml', 'apps/web/package-lock.json']), 'npm')
  // The root of a Git repository ends the search.
  assert.equal(await pm(folder(), ['pnpm-lock.yaml', 'apps/.git/HEAD']), 'npm')
  assert.equal(await pm(folder(), ['.git/HEAD']), 'npm')
})

test('no command prints the usage with exit code 1, and --help after a command with 0', async () => {
  const none = await cli(app(), [])
  assert.equal(none.code, 1)
  assert.match(none.output, /^Usage: ember-marquetry add/)
  for (const args of [
    ['add', '--help'],
    ['list', '-h'],
    ['nope', '-h'],
  ]) {
    const { code, output } = await cli(app(), args)
    assert.equal(code, 0, args.join(' '))
    assert.match(output, /^Usage: ember-marquetry add/, args.join(' '))
  }
})

test('an unknown command, an unknown option and a missing value are errors with the usage', async () => {
  for (const [args, message] of [
    [['remove', 'badge'], 'Unknown command "remove".\n\nUsage:'],
    [['add', 'badge', '--force'], 'Unknown option --force\n\nUsage:'],
    [['add', 'badge', '--view', '--cwd=a.b'], 'Unknown option --cwd=a.b\n\nUsage:'],
    [['add', 'badge', '--path'], '--path needs a value\n\nUsage:'],
  ]) {
    const { code, output } = await cli(app(), args)
    assert.equal(code, 1, message)
    assert.ok(output.startsWith(message), output)
  }
})

test('an unknown component with no near name has no suggestion', async () => {
  const { output } = await cli(app(), ['add', 'qqqqqqqqqq'])
  assert.equal(
    output,
    'Unknown component "qqqqqqqqqq".\nRun `ember-marquetry list` to see them all.\n',
  )
})

test('--view with no path shows 5 files and counts the others, also next to --diff', async () => {
  for (const args of [
    ['add', '--all', '--view'],
    ['add', '--all', '--view', '--diff'],
  ]) {
    const { code, output } = await cli(app(), args)
    assert.equal(code, 0)
    assert.equal(output.match(/^\/\/ app\/marquetry\//gm).length, 5)
    assert.match(output, /… and \d+ more files\.\n$/)
  }
  assert.doesNotMatch(
    (await cli(app(), ['add', '--all', '--view', 'badge.gts'])).output,
    /more files/,
  )
})

test('add asks nothing with no terminal', async () => {
  const cwd = app()
  await cli(cwd, ['add', 'button'])
  writeFileSync(target(cwd, 'components/inputs/button.gts'), 'mine\n')
  assert.deepEqual((await cli(cwd, ['add', 'button'], { answer: true })).questions, [])
})

test('--diff says when nothing changed', async () => {
  const cwd = app()
  await cli(cwd, ['add', 'badge'])
  assert.equal((await cli(cwd, ['add', 'badge', '--diff'])).output, 'No changes.\n')
  assert.equal((await cli(cwd, ['add', 'badge', '--diff', 'badge.gts'])).output, 'No changes.\n')
})

test('--dry-run names marquetry.json only when it is new, and says when no package is missing', async () => {
  const cwd = app()
  const first = (await cli(cwd, ['add', 'badge', '--dry-run'])).output
  assert.match(first, /^ember-marquetry 1\.2\.0: add badge\n\n/)
  assert.match(first, /^ {2}create {5}marquetry\.json$/m)
  await cli(cwd, ['add', 'badge'])
  const { dependencies } = JSON.parse(readFileSync(join(registryDir, 'manifest.json'), 'utf8'))
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ devDependencies: dependencies }))
  const second = (await cli(cwd, ['add', 'badge', '--dry-run'])).output
  assert.doesNotMatch(second, /marquetry\.json/)
  assert.match(second, /\nNo npm packages to install\.\n$/)
})

test('add says what it created, updated and skipped, and when all is up to date', async () => {
  const cwd = app()
  const first = (await cli(cwd, ['add', 'input'])).output
  assert.match(first, /^Created app\/marquetry\/components\/inputs\/input\.gts\n/)
  assert.match(first, /\nInstalling @ember-joinery\/ember@.* with pnpm…\n/)
  assert.match((await cli(cwd, ['add', 'input'])).output, /^Everything is up to date\.\n/)
  writeFileSync(target(cwd, 'helpers.ts'), 'mine\n')
  assert.match(
    (await cli(cwd, ['add', 'input'])).output,
    /^\nSkipped 1 changed file \(yours are kept\):\n {2}app\/marquetry\/helpers\.ts\nCompare with/,
  )
  assert.doesNotMatch((await cli(cwd, ['add', 'input'])).output, /up to date/)
  writeFileSync(target(cwd, 'components/inputs/input.gts'), 'mine\n')
  assert.match((await cli(cwd, ['add', 'input'])).output, /^\nSkipped 2 changed files \(/)
  assert.match((await cli(cwd, ['add', 'input', '-o'])).output, /^Updated app\/marquetry\//)
})

test('an app with no package.json gets each package', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'cli-app-'))
  assert.ok((await cli(cwd, ['add', 'badge'])).installs[0].specs.length > 0)
})

test('unifiedDiff joins near changes in one hunk, and divides far ones', () => {
  const lines = Array.from({ length: 30 }, (_, i) => `l${i}`)
  const text = changes => lines.map((line, i) => changes[i] ?? line).join('\n')
  const hunks = changes => unifiedDiff('x', text({}), text(changes)).match(/^@@.*@@$/gm)
  assert.deepEqual(hunks({ 5: 'a', 11: 'b' }), ['@@ -3,13 +3,13 @@'])
  assert.deepEqual(hunks({ 5: 'a', 12: 'b' }), ['@@ -3,7 +3,7 @@', '@@ -10,7 +10,7 @@'])
  assert.deepEqual(hunks({ 0: 'a', 29: 'b' }), ['@@ -1,4 +1,4 @@', '@@ -27,4 +27,4 @@'])
  assert.equal(
    unifiedDiff('x', 'a\nb\nc\n', 'b\nc\nd\n', '1.0.0'),
    '--- x (yours)\n+++ x (1.0.0)\n@@ -1,3 +1,3 @@\n-a\n b\n c\n+d\n',
  )
})
