import { STATE_ACTIONS } from './actions'
import type {
  ActionDefinition,
  CatalogOptions,
  ComponentDefinition,
  JsonSchema,
  StandardSchema,
} from './catalog'

export function schemaOf(
  source: { jsonSchema?: JsonSchema },
  schema: StandardSchema | undefined,
  options: CatalogOptions,
): JsonSchema {
  let out: JsonSchema | undefined = source.jsonSchema
  if (!out && schema) {
    try {
      out = schema['~standard'].jsonSchema?.input({ target: 'draft-2020-12' })
    } catch {
      out = undefined
    }
    out ??= options.toJsonSchema?.(schema)
  }
  const { $schema: _ignored, ...rest } = out ?? { type: 'object' }
  return rest
}

const idList: JsonSchema = { type: 'array', items: { type: 'string' } }

function elementVariant(
  [name, def]: [string, ComponentDefinition],
  call: JsonSchema,
  options: CatalogOptions,
): JsonSchema {
  const properties: Record<string, JsonSchema> = {
    type: { const: name },
    props: schemaOf(def, def.props, options),
    visible: {},
    repeat: {
      type: 'object',
      required: ['each'],
      properties: { each: { type: 'string' }, key: { type: 'string' } },
    },
  }
  if (def.children) properties.children = idList
  if (def.slots?.length) {
    properties.slots = {
      type: 'object',
      properties: Object.fromEntries(def.slots.map(slot => [slot, idList])),
      additionalProperties: false,
    }
  }
  if (def.events?.length) {
    properties.on = {
      type: 'object',
      properties: Object.fromEntries(
        def.events.map(event => [event, { anyOf: [call, { type: 'array', items: call }] }]),
      ),
      additionalProperties: false,
    }
  }
  return { type: 'object', description: def.description, required: ['type'], properties }
}

export function buildJsonSchema(
  components: Record<string, ComponentDefinition>,
  actions: Record<string, ActionDefinition>,
  options: CatalogOptions,
): JsonSchema {
  const actionNames = [...Object.keys(STATE_ACTIONS), ...Object.keys(actions)]
  const call: JsonSchema = {
    type: 'object',
    required: ['action'],
    properties: { action: { enum: actionNames }, params: { type: 'object' } },
  }
  const variants = Object.entries(components).map(entry => elementVariant(entry, call, options))
  return {
    type: 'object',
    required: ['root', 'elements'],
    properties: {
      root: { type: 'string', description: 'The id of the root element.' },
      elements: { type: 'object', additionalProperties: { anyOf: variants } },
      state: { type: 'object' },
    },
  }
}

const FORMAT_LINES = [
  'You build a user interface. You write a spec, and the app renders it.',
  '',
  '## Output format',
  'Write JSON Lines. Each line is one RFC 6902 JSON Patch operation on the spec document.',
  'Write one complete JSON object on each line. Do not write a code fence around the lines.',
  'The spec document has three keys:',
  '- `/root`: the id of the root element.',
  '- `/elements/<id>`: one element: `{ "type", "props", "children", "slots", "visible", "repeat", "on" }`.',
  '- `/state`: the data that the interface reads and changes.',
  'Elements are a flat map. `children` and `slots` hold element ids, not nested elements.',
  'Write the root first, then each parent before its children, so the interface shows as it streams.',
  '',
  'Example:',
]

const EXPRESSION_LINES = [
  '## Expressions',
  'A prop value is a literal or one of these expressions:',
  '- `{ "$state": "/path" }`: reads the state at a JSON pointer.',
  '- `{ "$bind": "/path" }`: reads the state, and writes it when the user changes the control.',
  '- `{ "$item": "/field" }`: reads a field of the current item of a repeat. `""` is the whole item.',
  '- `{ "$bindItem": "/field" }`: binds a control to a field of the current item.',
  '- `{ "$index": true }`: the index of the current item.',
  '- `{ "$cond": <condition>, "$then": <value>, "$else": <value> }`: selects a value.',
  '- `{ "$template": "Hello ${/user/name}" }`: fills a text from the state. `${$item/field}` and `${$index}` read the current item.',
  '',
  'A condition is a value (true when the value is truthy) or one of: `{ "eq": [a, b] }`, `neq`, `gt`, `gte`, `lt`, `lte`, `{ "and": [...] }`, `{ "or": [...] }`, `{ "not": <condition> }`.',
  'An element with `"visible": <condition>` shows only while the condition is true.',
  'An element with `"repeat": { "each": "/path", "key": "id" }` renders its children one time for each item of the list at that state pointer.',
  '',
  '## Actions',
  'An element starts an action from one of its events: `"on": { "<event>": { "action": "<name>", "params": { ... } } }`. A list of actions runs in order.',
  'Use only these actions:',
]

const RULE_LINES = [
  '## Rules',
  '- Give each element a short, unique id.',
  '- Do not write HTML, CSS, scripts or URLs with a `javascript:` scheme.',
  '- Put data in `/state` and read it with expressions, so one patch can change it later.',
]

function exampleLines(components: Record<string, ComponentDefinition>): string[] {
  const names = Object.keys(components)
  const container = names.find(name => components[name]!.children)
  const leaf = names.find(name => !components[name]!.children) ?? container ?? 'Component'
  const add = (path: string, value: unknown) => JSON.stringify({ op: 'add', path, value })
  const elements = container
    ? [
        add('/elements/main', { type: container, props: {}, children: ['first'] }),
        add('/elements/first', { type: leaf, props: {} }),
      ]
    : [add('/elements/main', { type: leaf, props: {} })]
  return [add('/root', 'main'), ...elements, add('/state/count', 0)]
}

function componentText(name: string, def: ComponentDefinition, options: CatalogOptions): string {
  const lines = [
    `### ${name}`,
    def.description,
    `Props: ${JSON.stringify(schemaOf(def, def.props, options))}`,
  ]
  lines.push(`Children: ${def.children ? 'yes' : 'no'}`)
  if (def.slots?.length) lines.push(`Slots: ${def.slots.join(', ')}`)
  if (def.events?.length) lines.push(`Events: ${def.events.join(', ')}`)
  return lines.join('\n')
}

function actionText(name: string, def: ActionDefinition, options: CatalogOptions): string {
  const params =
    def.params || def.jsonSchema
      ? ` Params: ${JSON.stringify(schemaOf(def, def.params, options))}`
      : ''
  const confirm = def.confirm ? ' The app asks the user before this action runs.' : ''
  return `- ${name}: ${def.description}${params}${confirm}`
}

/** The parts of a catalog that its prompt and its JSON Schema read. */
export interface CatalogParts {
  components: Record<string, ComponentDefinition>
  actions: Record<string, ActionDefinition>
  options: CatalogOptions
}

export function buildPrompt(
  { components, actions, options }: CatalogParts,
  rules: readonly string[],
): string {
  const componentBlocks = Object.entries(components).map(([name, def]) =>
    componentText(name, def, options),
  )
  const actionLines = [
    ...Object.entries(STATE_ACTIONS).map(([name, description]) => `- ${name}: ${description}`),
    ...Object.entries(actions).map(([name, def]) => actionText(name, def, options)),
  ]
  return [
    ...FORMAT_LINES,
    ...exampleLines(components),
    '',
    '## Components',
    'Use only these components. Use only the props that each schema permits.',
    '',
    componentBlocks.join('\n\n'),
    '',
    ...EXPRESSION_LINES,
    ...actionLines,
    '',
    ...RULE_LINES,
    ...rules.map(rule => `- ${rule}`),
    '',
  ].join('\n')
}
