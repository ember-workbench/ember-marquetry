# @ember-marquetry/inspector

A dev panel for the `<Render>` of [Marquetry](https://ember-workbench.dev/marquetry/). It shows:

- **Spec:** the tree of the elements from the root, and the spec as JSON.
- **Patches:** each patch of the stream, with its line number.
- **State:** the state after each change.
- **Problems:** the stream errors, the validation issues, the repairs, and the errors that
  `<Render>` gave to `@onError`.

The panel uses Joinery components: `Tabs`, `Table`, `Badge` and `ScrollArea`. Each value shows
as text. The panel never renders HTML from a spec.

## Install

```bash
pnpm add -D @ember-marquetry/inspector
```

The package needs `@ember-joinery/ember`, as `@ember-marquetry/joinery` does.

## Use it

Give the inspector the same spec as `<Render>`. A `Generation` has the patches and the stream
errors. Keep the state from `@onStateChange` and the errors from `@onError`, and give them to the
inspector too.

```gts
import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { Generation, Render, type MarquetryError } from '@ember-marquetry/ember'
import { Inspector } from '@ember-marquetry/inspector'
import { catalog, registry } from '@ember-marquetry/joinery'

export default class Playground extends Component {
  generation = new Generation({ owner: this, catalog })
  @tracked state: Record<string, unknown> | undefined
  @tracked errors: readonly MarquetryError[] = []

  onStateChange = (state: Record<string, unknown>) => (this.state = state)
  onError = (error: MarquetryError) => (this.errors = [...this.errors, error])

  <template>
    <Render
      @spec={{this.generation.spec}}
      @catalog={{catalog}}
      @registry={{registry}}
      @streaming={{this.generation.isStreaming}}
      @onStateChange={{this.onStateChange}}
      @onError={{this.onError}}
    />
    <Inspector
      @spec={{this.generation.spec}}
      @catalog={{catalog}}
      @streaming={{this.generation.isStreaming}}
      @patches={{this.generation.patches}}
      @streamErrors={{this.generation.errors}}
      @state={{this.state}}
      @errors={{this.errors}}
    />
  </template>
}
```

## Arguments

| Argument        | Value                                                                            |
| --------------- | -------------------------------------------------------------------------------- |
| `@spec`         | The spec. Required.                                                              |
| `@catalog`      | Optional. With a catalog, the panel shows the validation issues and the repairs. |
| `@streaming`    | True while the stream is open. Then the validation accepts a partial spec.       |
| `@patches`      | `generation.patches`: each patch with its line number.                           |
| `@streamErrors` | `generation.errors`: the lines that are not valid patches.                       |
| `@state`        | The state from `@onStateChange`. Default: the state of the spec.                 |
| `@errors`       | The errors from `@onError`.                                                      |
| `@label`        | The accessible name of the panel. Default: "Marquetry inspector".                |

Every argument except `@spec` is optional. Without `Generation`, give the spec of your own
source, for example the spec of an A2UI surface from `@ember-marquetry/a2ui`.

The text of the panel is in English. When the app registers `translator:main`, the panel gets each
string from it. The package exports `messages`, with the id and the English text of each string.

## Keyboard and screen readers

- The panel is a region with the name "Marquetry inspector".
- The tabs are Joinery tabs. Tab moves the focus to the selected tab. The arrow keys move to the
  next and the previous tab.
- Each table has a caption. The tree of the spec is a nested list.

## Functions

`specTree(spec)` gives the tree of a spec. `problems({ spec, catalog, streaming, streamErrors,
errors })` gives the list of problems. The panel uses them, and you can use them in a test or in
a log.

## Test support

`@ember-marquetry/inspector/test-support` has `InspectorHarness`. A tab shows its content only
when it is selected, so select the tab before you read its values.

```ts
import { InspectorHarness } from '@ember-marquetry/inspector/test-support'

const inspector = new InspectorHarness()
await inspector.select('patches')
await inspector.read('patches').should.deep.include({ line: 1, op: 'add', path: '/root' })
```

| Member                   | What it does                                                    |
| ------------------------ | --------------------------------------------------------------- |
| `tabs`, `selectedTab`    | The text of each tab, and the selected tab.                     |
| `select(tab)`, `trigger` | Selects a tab: `spec`, `patches`, `state` or `problems`.        |
| `tree`, `spec`           | The Spec tab: `{ id, type, depth }` for each element, the spec. |
| `patches`                | The Patches tab: `{ line, op, path }` for each patch.           |
| `state`                  | The State tab: the state.                                       |
| `problems`               | The Problems tab: `{ source, where, message }` for each one.    |
