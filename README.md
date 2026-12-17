# Marquetry

Generative UI for Ember, from your components.

A model streams a spec as JSON patches. A catalog of your components limits what the spec can
contain. `<Render>` shows each patch when it arrives. The model sends data, never code or HTML.
Marquetry ships a catalog of [Joinery](https://ember-workbench.dev/joinery/) components and
[Formwright](https://ember-workbench.dev/formwright/) forms, and adapters for A2UI, AG-UI and the
AI SDK UI message stream.

**Docs:** [ember-workbench.dev/marquetry](https://ember-workbench.dev/marquetry/) ·
[Guide](https://ember-workbench.dev/marquetry/guide/) ·
[Demo](https://ember-workbench.dev/marquetry/demo/) ·
[Knowledge base](https://ember-workbench.dev/marquetry/docs/index.html)

## Example

```gts
import Component from '@glimmer/component'
import { Generation, Render } from '@ember-marquetry/ember'
import { catalog, Confirm, registry } from '@ember-marquetry/joinery'

export default class Assistant extends Component {
  generation = new Generation({ owner: this, catalog })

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

The [guide](https://ember-workbench.dev/marquetry/guide/) shows how to connect a model stream,
add your own components to the catalog, and test the result with the harnesses.

## Packages

| Package                                                    | What it does                                                                       |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| [`@ember-marquetry/core`](packages/core)                   | Specs, the catalog, the stream compiler, expressions, validation and prompts       |
| [`@ember-marquetry/ember`](packages/ember)                 | The Ember renderer: `<Render>`, the registry, state, actions and `Generation`      |
| [`@ember-marquetry/joinery`](packages/joinery)             | The catalog and registry of Joinery components, with layout parts and page layouts |
| [`@ember-marquetry/formwright`](packages/formwright)       | `Form`, `Field` and `Fieldset` spec elements on Formwright and Joinery             |
| [`@ember-marquetry/chat`](packages/chat)                   | A chat thread with streamed markdown, agent surfaces, tool calls and approvals     |
| [`@ember-marquetry/markdown`](packages/markdown)           | A streamed markdown parser that gives a safe tree, with no HTML                    |
| [`@ember-marquetry/a2ui`](packages/a2ui)                   | Converts A2UI v0.9 messages to spec patches                                        |
| [`@ember-marquetry/ag-ui`](packages/ag-ui)                 | Reads an AG-UI event stream                                                        |
| [`@ember-marquetry/ai-sdk`](packages/ai-sdk)               | Reads a Vercel AI SDK UI message stream                                            |
| [`@ember-marquetry/sse`](packages/sse)                     | A fetch client for a JSONL or SSE endpoint                                         |
| [`@ember-marquetry/mcp-apps`](packages/mcp-apps)           | A host for MCP Apps: the sandbox proxy, the CSP and the JSON-RPC bridge            |
| [`@ember-marquetry/inspector`](packages/inspector)         | A dev panel that shows the spec, the patches, the state and the errors             |
| [`@ember-marquetry/test-support`](packages/test-support)   | Test harnesses, and a scripted stream that a test controls                         |
| [`@ember-marquetry/eslint-plugin`](packages/eslint-plugin) | ESLint rules for catalogs: descriptions, strict schemas, safe names                |
| [`@ember-marquetry/skills`](packages/skills)               | Installs the Marquetry skill for code agents into `.claude/`                       |
| [`ember-marquetry`](packages/cli)                          | A CLI that copies the Joinery components into your app, and updates them           |

Marquetry is part of the [Ember Workbench](https://ember-workbench.dev/).

## Developing

Use Node 24 and pnpm. Run each command with `volta run --node 24.11.1`.

```bash
pnpm install
pnpm build        # the packages
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test         # Vitest: the TypeScript packages and the examples
pnpm test:ember   # the Ember packages, in test-app
pnpm test:guide   # the guide, in docs-app
```

[AGENTS.md](AGENTS.md) has the rules for a change. The plan and the design decisions are in the
[knowledge base](https://ember-workbench.dev/marquetry/docs/index.html).

## License

MIT. See [LICENSE.md](LICENSE.md) and [NOTICE](NOTICE).
