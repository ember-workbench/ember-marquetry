# @ember-marquetry/joinery

The Marquetry catalog and registry of [Joinery](https://github.com/ember-workbench/ember-joinery)
components. A model builds a user interface from these components: it streams a spec, the
catalog validates the spec, and `<Render>` shows it with the Glimmer components of the registry.

The package has 69 components in six groups, layout parts and page templates, and four
add-ons: charts, a data table, a code block and the A2UI basic catalog.

## Install

```bash
pnpm add @ember-marquetry/joinery @ember-marquetry/core @ember-marquetry/ember \
  @ember-joinery/ember @ember-joinery/primitives @ember-marquetry/sse
```

Import the CSS of the layout parts once, for example in `app/app.ts`:

```ts
import '@ember-marquetry/joinery/marquetry.css'
```

Joinery gives the theme and the CSS of its components. Configure Joinery first, as its guide
tells you.

## Use it with `<Render>` and `Generation`

`catalog` tells the model what it can use. `registry` renders each component of the catalog.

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

On the server, send `catalog.prompt()` as the system prompt. `Confirm` is the dialog that an
action with `confirm` opens before it runs.

## Options

`catalog` uses the safe defaults. To change them, make your own catalog with
`createJoineryCatalog`. The `registry` renders each catalog that this function makes.

```ts
import { createJoineryCatalog } from '@ember-marquetry/joinery'
import { Rocket } from 'lucide'

export const catalog = createJoineryCatalog({
  urls: { hosts: ['example.com', '*.example.com'], mediaHosts: ['cdn.example.com'] },
  icons: { rocket: Rocket },
})
```

| Option            | What it does                                                                                                                                                                                                                                               |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `urls.hosts`      | The hosts that an absolute link (`href`) can have. `*.example.com` permits each subdomain. Without the list, each host is permitted.                                                                                                                       |
| `urls.mediaHosts` | The hosts that an absolute URL that the browser loads with no click can have: the `src` of `Image` and `Avatar`, the `image` of `Attachment`, and the `url` of the A2UI `Image`, `Video` and `AudioPlayer`. Without the list, such a URL must be relative. |
| `icons`           | More icons: a name and a `lucide` icon node. They add to the curated icons.                                                                                                                                                                                |

## The components

A test reads this list and the catalog, and fails when a component is not here.

| Group    | Components                                                                                                                                                                             |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Layout   | `Text`, `Heading`, `Link`, `Image`, `Icon`, `Stack`, `Grid`, `Split`, `SplitPane`, `GridAreas`, `GridArea`, `DashboardPage`, `DetailPage`, `WizardPage`, `WizardStep`                  |
| Display  | `Card`, `Table`, `Alert`, `Badge`, `Avatar`, `Separator`, `Progress`, `Skeleton`, `Empty`, `Item`, `Kbd`, `Spinner`, `AspectRatio`, `ScrollArea`, `Breadcrumb`, `Pagination`, `Rating` |
| Inputs   | `Button`, `Input`, `Select`, `ButtonGroup`, `Textarea`, `Checkbox`, `Switch`, `RadioGroup`, `NativeSelect`, `Combobox`, `Slider`, `Toggle`, `ToggleGroup`, `InputOTP`, `Calendar`      |
| Overlays | `Tabs`, `Tab`, `Dialog`, `Collapsible`, `Accordion`, `AccordionItem`, `AlertDialog`, `Sheet`, `Drawer`, `Popover`, `Tooltip`, `HoverCard`                                              |
| Menus    | `DropdownMenu`, `ContextMenu`, `Menubar`, `NavigationMenu`, `Command`                                                                                                                  |
| Chat     | `Message`, `Bubble`, `Marker`, `Trace`, `Attachment`                                                                                                                                   |

The add-ons have more components (see [Add-ons](#add-ons)):

| Add-on       | Components                                                                    |
| ------------ | ----------------------------------------------------------------------------- |
| `chart`      | `AreaChart`, `BarChart`, `LineChart`, `RadarChart`, `PieChart`, `RadialChart` |
| `data-table` | `DataTable`                                                                   |
| `code-block` | `CodeBlock`                                                                   |

### Compound components

A Joinery component with parts becomes one of three shapes in a spec:

- **A fixed part is a prop or a named slot.** A popup has a `trigger` slot. Put one `Button` in
  it: the button opens the popup. `Dialog`, `Sheet` and `Drawer` also have a `footer` slot.
- **A repeated part with content is a child element.** `Tabs` has `Tab` children, and
  `Accordion` has `AccordionItem` children. `Split` has `SplitPane` children, and `GridAreas` has
  `GridArea` children.
- **A repeated part that is plain data is a prop array.** The options of `Select`, the items of
  a menu and the columns of `Table` are arrays of objects.

```json
{
  "type": "Dialog",
  "props": { "title": "Delete the project?" },
  "slots": { "trigger": ["open-button"] },
  "children": ["warning"]
}
```

### Selections: bind, then emit

A control that the user changes has a value prop: `value`, `checked`, `open`, `page`, `step` or
`selection`. Bind it with `$bind` to a state path. When the user changes it, the component
writes the new value to the state first. Then it starts the actions of the event (`change`,
`openChange`, `select`, `selectionChange`). An action thus reads the new value from the state.

```json
{
  "type": "Select",
  "props": { "label": "Plan", "value": { "$bind": "/plan" }, "options": [] },
  "on": { "change": { "action": "savePlan", "params": { "plan": { "$state": "/plan" } } } }
}
```

Without a binding, the component keeps its own value.

## Layout

The layout has three levels.

1. **Parts.** `Stack` puts its children in a column or a row. `Grid` puts them in equal
   columns. `Split` makes panes that the user can resize. `Card`, `Tabs`, `Accordion`, `Sheet`,
   `Dialog` and `ScrollArea` also arrange content.
2. **Page templates.** `DashboardPage` has the slots `actions`, `metrics` and `aside`.
   `DetailPage` has the slots `breadcrumb`, `actions` and `aside`. `WizardPage` has `WizardStep`
   children, one step at a time, and Back, Next and Finish buttons. Each template has a `title`
   and an optional `description`. The children are the main content.
3. **The free grid.** `GridAreas` has named areas, and its `GridArea` children fill them.

The layout props can have one value, or a value for each breakpoint: `base`, `sm`, `md`, `lg`
and `xl`. `base` applies from a width of zero.

### The grammar of the free grid

```json
{
  "type": "GridAreas",
  "props": {
    "areas": {
      "base": [["header"], ["main"]],
      "md": [
        ["header", "header"],
        ["main", "side"]
      ]
    },
    "columns": { "md": ["2fr", "1fr"] },
    "gap": 4
  },
  "children": ["a-header", "a-main", "a-side"]
}
```

- `areas` is a list of rows. Each row has one area name for each column. Repeat a name to make
  an area larger. `.` is an empty cell. An area must be a rectangle.
- An area name has letters, digits, `_` and `-`, and it starts with a letter.
- A track size is `<n>fr`, `<n>px`, `<n>rem`, `<n>%`, `0`, `auto`, `min-content`,
  `max-content`, or `minmax(a, b)` of those.
- Each `GridArea` names an area of its parent. It does not show at a breakpoint that does not
  have its area.

`validateGridAreas(spec)` finds the problems. `repairGridAreas(spec)` repairs what it can.

## Safety

- **No HTML.** The renderer shows only catalog components. Each string from the model is text.
  The code of `CodeBlock` and the cells of `Table` and `DataTable` are text too.
- **URLs.** Each link (`href`) has one check, `isSafeUrl`. It permits `http:`, `https:`,
  `mailto:`, `tel:` and relative URLs. With `urls.hosts`, an absolute URL must have a host from
  the list.
- **Media URLs.** The browser loads an image, a video or audio with no click. A `$template` can
  put the state in the URL, so a URL of any host could send what the user types to that host.
  Each such URL has the check `isSafeMediaUrl`: a relative URL, or an `http:` or `https:` URL
  with a host of `urls.mediaHosts`. Repair removes an optional media prop that fails, so an
  `Avatar` shows its initials.
- **Icons.** An icon name must be in the list: the curated icons and the icons of your options.
- **Styles.** A style comes only from numbers and enums that a schema validated. The free grid
  accepts only its grammar, and the CSS text comes from the parsed parts. A chart colour comes
  from a fixed enum, and a chart key must be a plain name. A chart gives Joinery only the
  values of its keys from each row, so a row cannot set a `fill` or a `stroke`.

## A smaller prompt: `catalog.pick()`

The full catalog makes a long prompt. On 2026-12-01, the prompt of the 69 components was 51,327
characters (about 13,000 tokens). A pick of ten components for a dashboard was 10,275
characters. Send only the components that a request needs:

```ts
const dashboard = catalog.pick(['DashboardPage', 'Card', 'Table', 'Badge', 'Stack'])
const system = dashboard.prompt()
```

Use the same catalog, or a larger one, in `<Render>`. On the server, mark the prompt for caching.

## Add-ons

Each add-on is a subpath export with an optional peer dependency. The main entry does not import
them, so an app that does not use them does not load their packages.

| Subpath                               | Peer dependency             | Catalog and registry                    |
| ------------------------------------- | --------------------------- | --------------------------------------- |
| `@ember-marquetry/joinery/chart`      | `@ember-joinery/chart`      | `chartCatalog`, `chartRegistry`         |
| `@ember-marquetry/joinery/data-table` | `@ember-joinery/data-table` | `dataTableCatalog`, `dataTableRegistry` |
| `@ember-marquetry/joinery/code-block` | `@ember-joinery/code-block` | `codeBlockCatalog`, `codeBlockRegistry` |
| `@ember-marquetry/joinery/a2ui`       | `@ember-marquetry/a2ui`     | `a2uiCatalog`, `a2uiRegistry`           |

Install the peer dependency, then merge the add-on into your catalog and your registry. Do not
merge the A2UI add-on: see [A2UI basic catalog](#a2ui-basic-catalog).

```ts
import { mergeCatalogs } from '@ember-marquetry/core'
import { mergeRegistries } from '@ember-marquetry/ember'
import { catalog, registry } from '@ember-marquetry/joinery'
import { chartCatalog, chartRegistry } from '@ember-marquetry/joinery/chart'

export const appCatalog = mergeCatalogs(catalog, chartCatalog)
export const appRegistry = mergeRegistries(registry, chartRegistry)
```

Each subpath also exports its definitions (`chartDefinitions()`, `dataTableDefinitions()`,
`codeBlockDefinitions()`), to build a catalog with `defineCatalog`. The add-ons do not use the
options of `createJoineryCatalog`.

The prompt of each add-on alone, measured on 2026-12-01: charts 11,576 characters, the data
table 4,737 characters, the code block 3,538 characters. Each number includes the rules of the
spec format, which each prompt has. Thus the cost of an add-on in a merged catalog is less.

### Charts

The charts draw plain data: `data` is a list of rows.

- `AreaChart`, `BarChart` and `LineChart` take `xKey` (the category of each row) and `series`.
  Each series has a `key` of the rows, a `label` and a `color`.
- `RadarChart` takes `angleKey` and `series`.
- `PieChart` and `RadialChart` take `nameKey`, `valueKey` and `categories`. Each category has a
  `key` (a value of `nameKey`), a `label` and a `color`. A row with no category is grey.
- A `color` is `chart-1` to `chart-5`: the chart colours of the theme.
- Each chart has a `title`, its accessible name. `legend` (default: false) and `tooltip`
  (default: true) show a legend and a tooltip.

```json
{
  "type": "BarChart",
  "props": {
    "title": "Visits by month",
    "data": { "$state": "/visits" },
    "xKey": "month",
    "series": [{ "key": "desktop", "label": "Desktop", "color": "chart-1" }],
    "legend": true
  }
}
```

### Data table

`DataTable` shows `rows` in `columns`. A column has a `key`, a `label`, and optional `sortable`,
`align` and `format`. A format is `text`, `number`, `currency`, `percent`, `date` or `badge`.
`currency` (an ISO 4217 code) and `locale` (a BCP 47 tag) set the formats.

- `filter: true` shows a box that filters the rows.
- `pageSize` puts the rows on pages, with Previous and Next buttons.
- `selectable: true` shows a checkbox on each row. Bind `selection` to read the selected rows:
  it holds the value of `rowKey` of each row. A change writes `selection`, then starts
  `selectionChange`.

### Code block

`CodeBlock` shows `code` as text, with an optional `filename`, `lineNumbers` and a copy button
(`copy`, default: true). `language` colours the code. It is one of `bash`, `css`, `diff`,
`html`, `javascript`, `json`, `jsx`, `markdown`, `python`, `sql`, `tsx`, `typescript` and
`yaml`. Without `language`, the code is plain text.

### A2UI basic catalog

`@ember-marquetry/joinery/a2ui` is the catalog and the registry for the specs that
[`@ember-marquetry/a2ui`](../a2ui/README.md) makes from A2UI v0.9.1 messages. The components
have the A2UI names and the A2UI props, and they render with Joinery components. Use the catalog
as it is. Do not merge it with the Joinery catalog, because the two catalogs have the same names
(`Text`, `Image`, `Icon`, `Card`, `Tabs`, `Button`, `Slider`).

```ts
import { a2uiCatalog, a2uiEventHandler, a2uiRegistry } from '@ember-marquetry/joinery/a2ui'

const actions = {
  // Makes the A2UI client message with `toA2uiAction`, and gives it to your function.
  'a2ui.event': a2uiEventHandler(message => agent.send(message)),
  'a2ui.openUrl': ({ url }) => window.open(String(url), '_blank', 'noopener,noreferrer'),
}
```

```hbs
<Render
  @spec={{this.spec}}
  @catalog={{a2uiCatalog}}
  @registry={{a2uiRegistry}}
  @actions={{this.actions}}
/>
```

| A2UI            | Joinery                                                                           |
| --------------- | --------------------------------------------------------------------------------- |
| `Text`          | A paragraph. `h1` to `h5` are headings. `caption` is small, muted text.           |
| `Image`         | An image. `fit` and `variant` set the size.                                       |
| `Icon`          | A lucide icon for each A2UI icon name.                                            |
| `Video`         | The video player of the browser.                                                  |
| `AudioPlayer`   | The audio player of the browser, with `description` below it.                     |
| `Row`, `Column` | `Stack`.                                                                          |
| `List`          | `Stack`, which scrolls.                                                           |
| `Card`          | `Card`.                                                                           |
| `Tabs`          | Joinery `Tabs`. Each child is the panel of the tab at the same position.          |
| `Modal`         | Joinery `Dialog`. The `trigger` opens it.                                         |
| `Divider`       | `Separator`.                                                                      |
| `Button`        | A Joinery button around its child. `primary` is the default style of Joinery.     |
| `TextField`     | `Input`, or `Textarea` for `longText`. `number` and `obscured` set the type.      |
| `CheckBox`      | `Checkbox`.                                                                       |
| `ChoicePicker`  | `RadioGroup` for one value, `ToggleGroup` for chips or for more than one value.   |
| `Slider`        | `Slider`, with 100 steps between `min` and `max`.                                 |
| `DateTimeInput` | The date, time or date and time input of the browser. The value is ISO 8601 text. |

Each component accepts `weight` (the flex-grow in a `Row` or a `Column`). A container and a
media component accept `accessibility.label`, its accessible name. A control accepts
`accessibility.label` as a hidden label, and `accessibility.description` as help text.

What the catalog does not accept is a validation error from `catalog.validate(spec)`:

- `validationRegexp` of `TextField`, and `filterable: true` of `ChoicePicker`.
- An `Icon` from an `svgPath`, and an icon name that is not in the list.
- `accessibility` on `Text` and on `Divider`.
- A media URL that the URL rules of the catalog do not permit, such as `file:` or `data:`.
- A `Slider` or a `DateTimeInput` with no `label` and no `accessibility.label`.

The converter reports `checks` and the functions that it cannot convert. `Text` shows markdown
as plain text. A `DateTimeInput` value with a time zone (`Z` or `+02:00`) shows with no zone, and
the component reports it to `@onError`. A `Modal` with no `accessibility.label` gets the name "Dialog"
(`messages.a2uiModalTitle`).

## Copy the components: `npx ember-marquetry add`

The `ember-marquetry` CLI copies the source of a component into your app, as the `add` command
of shadcn does. You can then change the copy.

```bash
npx ember-marquetry add input
```

Put your copy in the registry in place of the component of the package:

```ts
import { mergeRegistries } from '@ember-marquetry/ember'
import { registry } from '@ember-marquetry/joinery'
import { Input } from './marquetry/components/inputs/input'

export const myRegistry = mergeRegistries(registry, { Input })
```

The CLI copies the components of the six groups. It does not copy the add-ons. See the README of
`ember-marquetry` for each command.

## Test support

`@ember-marquetry/joinery/test-support` has harnesses for the layout parts and the page
templates. A harness finds the element of a spec element by its id, with the
`data-test-mq-element` attribute.

| Harness                | What it reads                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------ |
| `StackHarness`         | `direction`, `gap`, `align`, `justify`, `wraps`                                      |
| `GridHarness`          | `columns`, `gap`                                                                     |
| `GridAreasHarness`     | `areas`, `shownAreas`, `areaElements`, `area(name)`, `columnTracks()`, `rowTracks()` |
| `DashboardPageHarness` | `title`, `description`, `headingLevel`, `main`, `actions`, `metrics`, `aside`        |
| `DetailPageHarness`    | `title`, `description`, `headingLevel`, `main`, `actions`, `breadcrumb`, `aside`     |
| `WizardPageHarness`    | `steps`, `currentStep`, `isLastStep`, `back()`, `next()`, `finish()`                 |

```ts
import { GridAreasHarness } from '@ember-marquetry/joinery/test-support'

const grid = new GridAreasHarness('layout')
await grid.read('shownAreas').should.eql(['header', 'main', 'side'])
```

The other components render Joinery components, and each one gets the spec id as its `@name`.
Thus the harnesses of Joinery find them by the spec id:

- `@ember-joinery/test-support` for the core groups, such as `new TabsHarness('settings')`.
  A `Split` is a `ResizableHarness`.
- `@ember-joinery/chart/test-support` for the charts: `ChartHarness` and `PolarChartHarness`.
- `@ember-joinery/data-table/test-support` for `DataTable`: `DataTableHarness`.
- `@ember-joinery/code-block/test-support` for `CodeBlock`: `CodeBlockHarness` and
  `setupClipboard`.
- `@ember-joinery/test-support` for the A2UI components too. For example, a `TextField` is an
  `InputHarness`, a `ChoicePicker` is a `RadioGroupHarness` or a `ToggleGroupHarness`, and a
  `Modal` is a `DialogHarness`. A `Tabs` tab has the value of its position: `'0'`, `'1'`.

`@ember-marquetry/test-support` has `RenderHarness`, for the fallbacks and the confirm dialog of
`<Render>`, and `scriptedStream`, for a stream that a test controls.
