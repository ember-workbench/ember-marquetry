// The shared styles of the Workbench guides (app/styles/workbench-guide.css, a copy that the kit
// writes) as a virtual module, `virtual:workbench-guide.css`. The file has no cascade layer, and its
// rules for headings and tables name each one in the prose, so as it is it would change what an
// example renders. Here it is in the layer `workbench-guide` (see app/styles/app.css for the order),
// and its scope stops at a preview (`.guide-stage`).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const ID = 'virtual:workbench-guide.css'
const FILE = fileURLToPath(new URL('./app/styles/workbench-guide.css', import.meta.url))

/**
 * The style sheet in its layer, with the previews out of its scope. In a scope, the browser does not
 * match `:root` or `html` to the root of the scope, so those rules name `:scope`.
 */
export function scopeGuide(css) {
  const rules = css.replace(/:root\b|^html(?=\s*\{)/gm, ':scope')
  return `@layer workbench-guide {\n@scope (:root) to (.guide-stage) {\n${rules}\n}\n}\n`
}

export function workbenchGuideCss() {
  return {
    name: 'workbench-guide-css',
    resolveId(id) {
      if (id === ID) return ID
    },
    load(id) {
      if (id !== ID) return
      this.addWatchFile(FILE)
      return scopeGuide(readFileSync(FILE, 'utf8'))
    },
  }
}
