// `--view`, `--diff` and `--dry-run`: they print, and write nothing.
import { SHOWN } from './args.mjs'
import { unifiedDiff } from './diff.mjs'
import { pickFiles } from './plan.mjs'

function showFiles({ files, options, log }) {
  const chosen = pickFiles(files, options.view)
  for (const f of chosen.slice(0, SHOWN)) log(`// ${f.shown}\n${f.theirs}\n`)
  if (options.view === true && chosen.length > SHOWN)
    log(`… and ${chosen.length - SHOWN} more files.\n`)
}

function showDiffs({ files, options, log, manifest }) {
  const chosen = pickFiles(files, options.diff).filter(f => f.status !== 'unchanged')
  const shown = options.diff === true ? chosen.slice(0, SHOWN) : chosen
  for (const f of shown) log(unifiedDiff(f.shown, f.yours ?? '', f.theirs, manifest.version))
  if (shown.length < chosen.length) {
    log(`… and ${chosen.length - SHOWN} more changed files. Name one: --diff <file>.\n`)
  }
  if (chosen.length === 0) log('No changes.\n')
}

function showPlan({ files, items, specs, config, configName, log, manifest }) {
  log(`ember-marquetry ${manifest.version}: add ${items.join(', ')}\n\n`)
  for (const f of files) log(`  ${f.status.padEnd(9)}  ${f.shown}\n`)
  if (!config) log(`  ${'create'.padEnd(9)}  ${configName}\n`)
  log(specs.length ? `\nWould install: ${specs.join(' ')}\n` : '\nNo npm packages to install.\n')
}

/** Prints the preview that the options ask for. Gives false when they ask for none. */
export function preview(plan) {
  const { options } = plan
  if (options.view) showFiles(plan)
  else if (options.diff) showDiffs(plan)
  else if (options.dryRun) showPlan(plan)
  else return false
  return true
}
