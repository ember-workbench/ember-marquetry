# The catalog

The catalog is the list of what a model can render and do. Each component has a
[Standard Schema](https://standardschema.dev) for its props (zod, valibot, ArkType).

```ts
import { defineCatalog } from '@ember-marquetry/core'
import { z } from 'zod'

export const catalog = defineCatalog({
  components: {
    Heading: {
      description: 'A heading.',
      props: z.strictObject({ text: z.string() }),
    },
    Stack: {
      description: 'Children in a column.',
      props: z.strictObject({ gap: z.number().optional() }),
      children: true,
    },
  },
})
```

A component definition has a `description` for the model and a `props` schema. It can also
have `children: true`, `slots` and `events`. The ready catalog of Joinery components is on
[Components](/components/index.md).

## The methods

| Method                                 | What it does                                                            |
| -------------------------------------- | ----------------------------------------------------------------------- |
| `catalog.prompt({ rules })`            | The system prompt that teaches a model the format and this catalog.     |
| `catalog.jsonSchema()`                 | A JSON Schema for a complete spec, for tool definitions.                |
| `catalog.validate(spec)`               | The issues of a spec. `{ partial: true }` while the stream is open.     |
| `catalog.repair(spec)`                 | Removes unknown props, coerces simple types, removes broken references. |
| `catalog.validateProps(type, props)`   | Checks resolved props. The renderer calls it for each element.          |
| `catalog.validateAction(name, params)` | Checks the params of an action before it runs.                          |
| `catalog.pick(names)`                  | A smaller catalog, so a request sends a shorter prompt.                 |
| `mergeCatalogs(a, b)`                  | One catalog from many. The last one wins.                               |

## Try it

The spec in this example has three problems. It has a type that is not in the catalog and a prop of
the wrong type. It also has a prop that the schema does not list. `validate` finds the issues.
`repair` removes the prop that it can remove.

<Example @name="catalog-checks" @title="validate, repair, prompt, pick and mergeCatalogs" />

## A smaller prompt

The full Joinery catalog makes a long prompt. Send only the components that a request needs. Use the
same catalog, or a larger one, in `<Render>`:

```ts
const dashboard = catalog.pick(['DashboardPage', 'Card', 'Table', 'Badge', 'Stack'])
const system = dashboard.prompt()
```

## Options of the Joinery catalog

`catalog` of `@ember-marquetry/joinery` uses the safe defaults. To change them, make your own
catalog with `createJoineryCatalog`. The `registry` renders each catalog that this function
makes.

```ts
import { createJoineryCatalog } from '@ember-marquetry/joinery'
import { Rocket } from 'lucide'

export const catalog = createJoineryCatalog({
  urls: { hosts: ['example.com', '*.example.com'], mediaHosts: ['cdn.example.com'] },
  icons: { rocket: Rocket },
})
```

## The registry

`defineRegistry(catalog, components)` from `@ember-marquetry/ember` maps each component name of the
catalog to a Glimmer component. A name that is not there and a name that is not in the catalog are
type errors. A component with other props is also a type error. `mergeRegistries(a, b)` merges
registries.

A registered component gets `@props`, `@id`, `@element`, `@emit`, `@update`, `@bindings`,
`@slots`, `@child` and `@report`, and it yields its children. Put `...attributes` on its root
element: `<Render>` sends `data-test-mq-element` through it.

## Validation from JSON Schema

A model can write the rules of a form as JSON Schema. `compileJsonSchema(schema)` makes a
Standard Schema validator from it. It does not read `pattern`, because a regular expression
from a model can stop the page. Each keyword that it does not read is in `issues`. The server
must validate the data again.

## Catalogs from other libraries

A library can ship its own catalog and registry. Merge them with `mergeCatalogs` and
`mergeRegistries`, as you merge the add-ons.

| Package                                                                                               | Components                                                   | What it gives                                                                                         |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| [`@ember-lattice/marquetry`](https://github.com/joegaudet/ember-lattice/tree/main/packages/marquetry) | `LatticeGrid`, `LatticeList`, `LatticeBoard`, `LatticeSheet` | A virtual data grid, list, board and spreadsheet from [Lattice](https://joegaudet.com/ember-lattice/) |

```ts
import { mergeCatalogs } from '@ember-marquetry/core'
import { mergeRegistries } from '@ember-marquetry/ember'
import { catalog, registry } from '@ember-marquetry/joinery'
import { latticeCatalog, latticeRegistry } from '@ember-lattice/marquetry'

export const appCatalog = mergeCatalogs(catalog, latticeCatalog)
export const appRegistry = mergeRegistries(registry, latticeRegistry)
```
