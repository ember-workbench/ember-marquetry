# Installation

How to install Marquetry and show a spec in your app.

Marquetry works with Ember 6.12 LTS and 7, in Vite (Embroider) apps and classic ember-cli apps. Its
Ember packages are v2 addons. The repository has an example of each kind of app in
[`examples/`](https://github.com/ember-workbench/ember-marquetry/tree/main/examples). CI builds and tests
each one.

<div class="callout">

**Not on npm yet.** Joinery is on npm, but Marquetry is not on npm yet. Until the first release
of Marquetry, use the steps that the example apps use in the repository.

</div>

## Add the packages

```bash
pnpm add @ember-marquetry/joinery @ember-marquetry/core @ember-marquetry/ember \
  @ember-joinery/ember @ember-joinery/primitives @ember-marquetry/sse
pnpm add --save-dev @ember-marquetry/test-support
```

## Import the CSS

Configure Joinery first, as the [Joinery guide](https://ember-workbench.dev/ember-joinery/guide/)
tells you. Then import the CSS of the Marquetry layout parts one time, in `app/app.ts`:

```ts
import '@ember-joinery/ember/tokens.css'
import '@ember-joinery/ember/joinery.css'
import '@ember-marquetry/joinery/marquetry.css'
```

## Forms: `setupMarquetryForms`

The `Form` and `Field` elements of a spec need
[`@ember-marquetry/formwright`](/interfaces/forms.md). Use Formwright 1.3, not 2.0:

```bash
pnpm add @ember-marquetry/formwright @ember-formwright/ember@^1.3.0 @ember-joinery/formwright
pnpm add --save-dev @ember-formwright/test-support@^1.3.0
```

Register the Joinery controls and field layouts with Formwright one time, at boot, in
`app/app.ts`:

```ts
import { setupMarquetryForms } from '@ember-marquetry/formwright'

setupMarquetryForms()
```

`setupMarquetryForms()` does not change the default layout of the other forms of your app. If
your app calls `setupJoineryForms()`, it does not need `setupMarquetryForms()`. This guide calls
it in its own `app/app.ts`.

## Show a spec

`catalog` tells the model what it can use. `registry` renders each component of the catalog.
`Generation` reads a stream and gives the spec so far.

```gts
import Component from '@glimmer/component'
import { Generation, Render } from '@ember-marquetry/ember'
import { catalog, Confirm, registry } from '@ember-marquetry/joinery'
import { streamFrom } from '@ember-marquetry/sse'

export default class Assistant extends Component {
  generation = new Generation({ owner: this, catalog })

  ask = (prompt: string) => {
    this.generation.run(streamFrom('/api/ui', { method: 'POST', body: prompt }))
  }

  <template>
    <Render
      @spec={{this.generation.spec}}
      @catalog={{catalog}}
      @registry={{registry}}
      @streaming={{this.generation.isStreaming}}
      @Confirm={{Confirm}}
    />
  </template>
}
```

On the server, send `catalog.prompt()` as the system prompt. The
[Node example](/tools/server-node.md) and the [Rails example](/tools/server-rails.md) show a
complete endpoint. The [introduction](/getting-started/introduction.md) plays a recorded stream
in place of a server.

## Tests

`@ember-marquetry/test-support` has `RenderHarness` and `scriptedStream`, so a test needs no
model and no network. See [Testing](/production/testing.md).
