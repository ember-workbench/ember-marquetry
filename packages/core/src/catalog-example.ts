import type { ComponentDefinition, JsonSchema } from './catalog'
import { schemaOf, type CatalogParts } from './catalog-prompt'

const isSchema = (value: unknown): value is JsonSchema =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

/** The value that the schema gives itself, in a list: an empty list when it gives none. */
function givenBy(schema: JsonSchema): unknown[] {
  for (const key of ['const', 'default']) if (Object.hasOwn(schema, key)) return [schema[key]]
  return [...listOf(schema.enum), ...listOf(schema.examples)].slice(0, 1)
}

function objectSample(schema: JsonSchema): Record<string, unknown> {
  const properties = isSchema(schema.properties) ? schema.properties : {}
  return Object.fromEntries(
    listOf(schema.required).map(name => [String(name), sampleOf(properties[String(name)])]),
  )
}

const SAMPLES: Record<string, (schema: JsonSchema) => unknown> = {
  object: objectSample,
  array: schema =>
    Array.from({ length: Number(schema.minItems ?? 0) }, () => sampleOf(schema.items)),
  number: schema => schema.minimum ?? 1,
  integer: schema => schema.minimum ?? 1,
  boolean: () => true,
  null: () => null,
}

/** A small value for a JSON Schema: an object has its required properties only. */
function sampleOf(schema: unknown): unknown {
  if (!isSchema(schema)) return 'Example'
  const [given] = givenBy(schema)
  if (given !== undefined) return given
  const [choice] = [...listOf(schema.anyOf), ...listOf(schema.oneOf)]
  if (choice !== undefined) return sampleOf(choice)
  const type = String([schema.type].flat()[0])
  return Object.hasOwn(SAMPLES, type) ? SAMPLES[type]!(schema) : 'Example'
}

interface Candidate {
  type: string
  props: Record<string, unknown>
}

/** Says if the schema of a component accepts these props. */
export type AcceptsProps = (type: string, props: Record<string, unknown>) => boolean

/**
 * The patches of the example of the prompt: a container with one child, or one element when no
 * component has children. The props have a value for each required prop. A component whose
 * schema refuses these values is the example only when no other component can be.
 */
export function exampleLines({ components, options }: CatalogParts, accepts: AcceptsProps) {
  const choose = (use: (def: ComponentDefinition) => boolean): Candidate | undefined => {
    const candidates = Object.entries(components)
      .filter(([, def]) => use(def))
      .map(([type, def]) => ({ type, props: objectSample(schemaOf(def, def.props, options)) }))
    return candidates.find(({ type, props }) => accepts(type, props)) ?? candidates[0]
  }
  const container = choose(def => Boolean(def.children))
  const leaf = choose(def => !def.children) ?? container ?? { type: 'Component', props: {} }
  const add = (path: string, value: unknown) => JSON.stringify({ op: 'add', path, value })
  const elements = container
    ? [add('/elements/main', { ...container, children: ['first'] }), add('/elements/first', leaf)]
    : [add('/elements/main', leaf)]
  return [add('/root', 'main'), ...elements, add('/state/count', 0)]
}
