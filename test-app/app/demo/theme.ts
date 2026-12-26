import { tracked } from '@glimmer/tracking'
import { registerDestructor } from '@ember/destroyable'

export type ThemeChoice = 'light' | 'dark' | 'system'

const KEY = 'marquetry-demo-theme'
const query = () => window.matchMedia?.('(prefers-color-scheme: dark)')

// The playground starts dark, as each Workbench page. Storage can throw (private mode, blocked site
// data). The theme then is not kept.
function read(): ThemeChoice {
  try {
    const value = localStorage.getItem(KEY)
    return value === 'light' || value === 'system' ? value : 'dark'
  } catch {
    return 'dark'
  }
}

function write(choice: ThemeChoice) {
  try {
    if (choice === 'dark') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, choice)
  } catch {
    // The choice applies to this page only.
  }
}

/**
 * The light or dark mode of the demo, as in `examples/ember-vite-basic`: Joinery's tokens
 * switch with a `.dark` class on `<html>`. The owner's destruction removes the listener.
 */
export class Theme {
  @tracked choice: ThemeChoice = read()

  constructor(owner: object) {
    const media = query()
    const onChange = () => this.apply()
    media?.addEventListener('change', onChange)
    registerDestructor(owner, () => media?.removeEventListener('change', onChange))
  }

  set = (choice: ThemeChoice) => {
    this.choice = choice
    write(choice)
    this.apply()
  }

  apply() {
    const dark = this.choice === 'dark' || (this.choice === 'system' && query()?.matches === true)
    document.documentElement.classList.toggle('dark', dark)
  }
}
