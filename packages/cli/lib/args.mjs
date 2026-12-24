// The arguments of the CLI: shadcn's flags, and the usage text.
export const DEFAULT_PATH = 'app/marquetry'
export const SHOWN = 5 // --diff and --view without a path show this many files, as shadcn's do

export const USAGE = `Usage: ember-marquetry add [components...] [options]
       ember-marquetry list
       ember-marquetry --version

Options for add:
  -y, --yes            skip the confirmation prompt (changed files are kept)
  -o, --overwrite      overwrite existing files
  -c, --cwd <cwd>      the app's folder (default: the current folder)
  -a, --all            add every component
  -p, --path <path>    where the files go (default: marquetry.json's path, or ${DEFAULT_PATH})
  -s, --silent         mute output
      --dry-run        show what would change, and write nothing
      --diff [path]    show diffs: the first ${SHOWN} changed files, or that file (implies --dry-run)
      --view [path]    show this version's files: the first ${SHOWN}, or that one (implies --dry-run)
`

const FLAGS = {
  '-y': 'yes',
  '--yes': 'yes',
  '-o': 'overwrite',
  '--overwrite': 'overwrite',
  '-a': 'all',
  '--all': 'all',
  '-s': 'silent',
  '--silent': 'silent',
  '--dry-run': 'dryRun',
  '-h': 'help',
  '--help': 'help',
}
const VALUES = { '-c': 'cwd', '--cwd': 'cwd', '-p': 'path', '--path': 'path' }

/** The value of `--cwd` or `--path`. The next option is not a value. */
function requiredValue(arg, next) {
  if (next === undefined || next.startsWith('-')) throw new Error(`${arg} needs a value`)
  return next
}

/** A file name has a dot, which no component name does. */
const isFileName = next => next !== undefined && next.includes('.') && !next.startsWith('-')

/** Reads one argument into `options`. Gives the number of arguments after it that it used. */
function readArgument(options, arg, next) {
  if (Object.hasOwn(FLAGS, arg)) {
    options[FLAGS[arg]] = true
    return 0
  }
  if (Object.hasOwn(VALUES, arg)) {
    options[VALUES[arg]] = requiredValue(arg, next)
    return 1
  }
  if (arg === '--diff' || arg === '--view') {
    options[arg.slice(2)] = isFileName(next) ? next : true
    return isFileName(next) ? 1 : 0
  }
  if (arg.startsWith('-')) throw new Error(`Unknown option ${arg}`)
  options.names.push(arg)
  return 0
}

/**
 * shadcn's flags. `--diff` and `--view` take an optional path: the next argument, when it is a
 * file name.
 */
export function parse(argv) {
  const options = { names: [] }
  for (let i = 0; i < argv.length; i++) i += readArgument(options, argv[i], argv[i + 1])
  return options
}
