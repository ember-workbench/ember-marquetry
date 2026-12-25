# @ember-marquetry/a2ui

Converts [A2UI](https://a2ui.org) v0.9 server messages to
[Marquetry](https://ember-workbench.dev/marquetry/) spec patches, so an Ember app can render
the interface of an A2UI agent.

```bash
pnpm add @ember-marquetry/a2ui
```

```ts
import { createA2uiConverter, toA2uiAction } from '@ember-marquetry/a2ui'

const converter = createA2uiConverter()
for (const message of messages) {
  const { surfaceId, ops, issues, deleted } = converter.push(message)
  // Apply `ops` to the spec of the surface, or read converter.spec(surfaceId).
}
```

The element types keep the A2UI names (`Text`, `Column`, `Button`). The app needs a catalog
and a registry for those names. `@ember-marquetry/joinery/a2ui` has both, for each component of
the A2UI basic catalog, on Joinery components:

```ts
import { a2uiCatalog, a2uiRegistry } from '@ember-marquetry/joinery/a2ui'
```

```hbs
<Render
  @spec={{this.spec}}
  @catalog={{a2uiCatalog}}
  @registry={{a2uiRegistry}}
  @actions={{this.actions}}
/>
```

The catalog has the `a2ui.event` and `a2ui.openUrl` actions. `a2uiEventHandler(send)` is a
handler for `a2ui.event` that gives the message of `toA2uiAction` to `send`. `catalog.validate(spec)` reports
each prop that the components do not support. See the README of `@ember-marquetry/joinery`.

## What it converts

| A2UI                                 | Marquetry                                               |
| ------------------------------------ | ------------------------------------------------------- |
| `createSurface`                      | An empty spec with the root `root`.                     |
| `updateComponents`                   | One `add` patch for each component.                     |
| `updateDataModel`                    | Patches to `/state`.                                    |
| `children: ["a", "b"]`, `child`      | `children`.                                             |
| `children: { componentId, path }`    | `children` with `repeat: { each: path }`.               |
| `tabs: [{ title, child }]`           | `props.tabs` for the titles, `children` for the panels. |
| `trigger`, `content` (Modal)         | `slots`.                                                |
| `{ "path": "/x" }`                   | `$state`, or `$bind` for the value of an input.         |
| `{ "path": "x" }` (relative)         | `$item`, or `$bindItem` for the value of an input.      |
| `formatString`                       | `$template`.                                            |
| `action.event`                       | The `a2ui.event` action.                                |
| `action.functionCall` with `openUrl` | The `a2ui.openUrl` action.                              |

With your own catalog, add `a2ui.event` and `a2ui.openUrl` to its actions. In the `a2ui.event`
handler, `toA2uiAction(params)` makes the client message for the agent.

## What it does not convert

The converter reports each of these in `issues`, and never drops a value silently:

- Function calls other than `formatString`, and a `formatString` that calls a function.
- `checks` on input components.
- A template with a relative path (a repeat inside a repeat).
- Function actions other than `openUrl`.
- `theme` and `sendDataModel` on `createSurface`. The app applies a theme, and sends the data
  model with its client messages, if it wants to.
- A child id that is not a string, and a tab that is not an object or has no `child`. The
  converter leaves them out.
- A `child` next to `children`, and `children` next to `tabs`. The converter uses the list, or the
  tabs.
- A second kind of message in one message, and a key that it does not read, such as `contents` on
  `updateDataModel`.
- The key `__proto__` in a component.
