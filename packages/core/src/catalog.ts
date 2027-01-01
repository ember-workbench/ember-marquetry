import { isStateAction } from './actions'
import { repairSpec, validateSpec } from './catalog-check'
import { repairResolved, type CatalogLookup } from './catalog-repair'
import { exampleLines } from './catalog-example'
import { buildJsonSchema, buildPrompt } from './catalog-prompt'
import type { Spec } from './spec'

/** The part of Standard Schema (standardschema.dev) that Marquetry uses. */
export interface StandardSchema<Output = unknown> {
  readonly '~standard': {
    readonly version: 1
    readonly vendor: string
    readonly validate: (value: unknown) => StandardResult<Output> | Promise<StandardResult<Output>>
    readonly types?: { readonly input: unknown; readonly output: Output } | undefined
    /** Standard JSON Schema, where the library has it. */
    readonly jsonSchema?: { readonly input: (options: { target: string }) => JsonSchema }
  }
}

type StandardResult<Output> =
  | { readonly value: Output; readonly issues?: undefined }
  | { readonly issues: readonly StandardIssue[] }

interface StandardIssue {
  readonly message: string
  readonly path?: readonly (PropertyKey | { readonly key: PropertyKey })[] | undefined
}

export type JsonSchema = Record<string, unknown>

export interface ComponentDefinition {
  /** What the component is for. The model reads this. */
  description: string
  /** A Standard Schema for the props: zod, valibot, ArkType and others. */
  props: StandardSchema
  /** True when the component renders `children`. */
  children?: boolean
  /** The names of the slots that the component has. */
  slots?: readonly string[]
  /** The names of the events that can start an action. */
  events?: readonly string[]
  /** A JSON Schema for the props. Default: the one that the schema library gives. */
  jsonSchema?: JsonSchema
}

export interface ActionDefinition {
  description: string
  params?: StandardSchema
  /** True when the user must agree before the action runs. */
  confirm?: boolean | { title?: string; description?: string }
  jsonSchema?: JsonSchema
}

export type IssueCode =
  | 'no-root'
  | 'unknown-type'
  | 'invalid-props'
  | 'missing-child'
  | 'children-not-allowed'
  | 'unknown-slot'
  | 'cycle'
  | 'unknown-event'
  | 'unknown-action'

export interface Issue {
  code: IssueCode
  elementId?: string
  /** Where in the element: `['props', 'text']` is reported as `['text']` for invalid props. */
  path: (string | number)[]
  message: string
}

export type Repair =
  | {
      kind: 'removed-prop' | 'coerced-prop'
      elementId: string
      prop: string
      from: unknown
      to?: unknown
    }
  | { kind: 'removed-child'; elementId: string; child: string }
  | { kind: 'removed-slot'; elementId: string; slot: string }
  | { kind: 'removed-event'; elementId: string; event: string }
  | { kind: 'removed-action'; elementId: string; event: string; action: string }

export type PropsResult =
  { ok: true; props: Record<string, unknown> } | { ok: false; issues: Issue[] }

export interface ValidateOptions {
  /** True while the stream is open: a child or a root that did not arrive yet is not an error. */
  partial?: boolean
}

export interface PromptOptions {
  /** More rules for the model, one for each line. */
  rules?: readonly string[]
}

export interface CatalogOptions {
  /** Converts a schema to JSON Schema when the library has no Standard JSON Schema. */
  toJsonSchema?: (schema: StandardSchema) => JsonSchema
}

export interface CatalogDefinition<
  C extends Record<string, ComponentDefinition> = Record<string, ComponentDefinition>,
  A extends Record<string, ActionDefinition> = Record<string, ActionDefinition>,
> extends CatalogOptions {
  components: C
  actions?: A
}

/** The output type of the props schema of a catalog component. */
export type PropsOf<T extends Catalog, Name extends keyof T['components']> =
  T['components'][Name]['props'] extends StandardSchema<infer Output> ? Output : never

export interface Catalog<
  C extends Record<string, ComponentDefinition> = Record<string, ComponentDefinition>,
  A extends Record<string, ActionDefinition> = Record<string, ActionDefinition>,
> {
  readonly components: C
  readonly actions: A
  readonly options: CatalogOptions
  /** Checks a spec. Expressions resolve against the state of the spec first. */
  validate(spec: Spec, options?: ValidateOptions): Issue[]
  /** Checks props that are already resolved. The renderer uses this for each element. */
  validateProps(type: string, props: unknown): PropsResult
  /** Checks the resolved params of an action before it runs. */
  validateAction(name: string, params: unknown): PropsResult
  /** Repairs what it can, and returns the issues that stay. The input does not change. */
  repair(spec: Spec, options?: ValidateOptions): { spec: Spec; repairs: Repair[]; issues: Issue[] }
  /** Repairs props that are already resolved. */
  repairProps(
    type: string,
    props: Record<string, unknown>,
  ): {
    props: Record<string, unknown>
    repairs: { kind: 'removed-prop' | 'coerced-prop'; prop: string; from: unknown; to?: unknown }[]
    issues: Issue[]
  }
  /** The system prompt that teaches a model the format and this catalog. */
  prompt(options?: PromptOptions): string
  /** A JSON Schema for a complete spec, for tool definitions and structured output. */
  jsonSchema(): JsonSchema
  /** A catalog with only these components, so that a request sends a shorter prompt. */
  pick<Name extends keyof C & string>(names: readonly Name[]): Catalog<Pick<C, Name>, A>
}

function issuePath(issue: StandardIssue): (string | number)[] {
  return (issue.path ?? []).map(segment => {
    const key = typeof segment === 'object' && segment !== null ? segment.key : segment
    return typeof key === 'number' ? key : String(key)
  })
}

function runSchema(schema: StandardSchema, value: unknown, code: IssueCode): PropsResult {
  const result = schema['~standard'].validate(value)
  if (result instanceof Promise) {
    // Nobody waits for this promise; a rejection must not become an unhandled one.
    result.catch(() => {})
    return {
      ok: false,
      issues: [
        { code, path: [], message: 'Schemas that validate asynchronously are not supported' },
      ],
    }
  }
  if (result.issues) {
    return {
      ok: false,
      issues: result.issues.map(issue => ({
        code,
        path: issuePath(issue),
        message: issue.message,
      })),
    }
  }
  return { ok: true, props: (result.value ?? {}) as Record<string, unknown> }
}

function notInCatalog(code: IssueCode, name: string): PropsResult {
  return { ok: false, issues: [{ code, path: [], message: `"${name}" is not in the catalog` }] }
}

/** Props or params that no schema checks. */
function unchecked(value: unknown): PropsResult {
  return { ok: true, props: (value ?? {}) as Record<string, unknown> }
}

/**
 * Defines what a model can render and what it can do: the components, with a schema for the
 * props of each one, and the actions.
 */
export function defineCatalog<
  const C extends Record<string, ComponentDefinition>,
  const A extends Record<string, ActionDefinition> = Record<never, ActionDefinition>,
>(definition: CatalogDefinition<C, A>): Catalog<C, A> {
  const components = definition.components
  const actions = (definition.actions ?? {}) as A
  const options: CatalogOptions = { toJsonSchema: definition.toJsonSchema }

  for (const name of Object.keys(actions)) {
    if (name.startsWith('state.')) {
      throw new Error(`The action name "${name}" is reserved: "state." names are state actions`)
    }
  }

  const component = (type: unknown): ComponentDefinition | undefined =>
    typeof type === 'string' && Object.hasOwn(components, type) ? components[type] : undefined

  const knownAction = (name: unknown): boolean =>
    typeof name === 'string' && (isStateAction(name) || Object.hasOwn(actions, name))

  function validateProps(type: string, props: unknown): PropsResult {
    const def = component(type)
    if (!def) return notInCatalog('unknown-type', type)
    return runSchema(def.props, props ?? {}, 'invalid-props')
  }

  function validateAction(name: string, params: unknown): PropsResult {
    if (isStateAction(name)) return unchecked(params)
    const def = Object.hasOwn(actions, name) ? actions[name] : undefined
    if (!def) return notInCatalog('unknown-action', name)
    if (!def.params) return unchecked(params)
    return runSchema(def.params, params ?? {}, 'invalid-props')
  }

  const lookup: CatalogLookup = { component, knownAction, validateProps }

  const catalog: Catalog<C, A> = {
    components,
    actions,
    options,
    validate: (spec, validateOptions) => validateSpec(lookup, spec, validateOptions),
    validateProps,
    validateAction,
    repair: (spec, validateOptions) => repairSpec(lookup, spec, validateOptions),
    repairProps(type, props) {
      const fixed = repairResolved(next => validateProps(type, next), props, new Set())
      if (fixed.issues.length > 0) return fixed
      // The schema output has the defaults and the transforms of the schema.
      const result = validateProps(type, fixed.props)
      return result.ok ? { ...fixed, props: result.props } : fixed
    },
    prompt({ rules = [] }: PromptOptions = {}) {
      const parts = { components, actions, options }
      const example = exampleLines(parts, (type, props) => validateProps(type, props).ok)
      return buildPrompt(parts, rules, example)
    },
    jsonSchema: () => buildJsonSchema(components, actions, options),
    pick(names) {
      const picked: Record<string, ComponentDefinition> = {}
      for (const name of names) {
        const def = component(name)
        if (!def) throw new Error(`The catalog has no component "${name}"`)
        picked[name] = def
      }
      return defineCatalog({ ...options, components: picked, actions }) as unknown as Catalog<
        Pick<C, (typeof names)[number]>,
        A
      >
    },
  }
  return catalog
}

/** Merges catalogs. For a name in more than one catalog, the last one wins. */
export function mergeCatalogs(...catalogs: Catalog[]): Catalog {
  return defineCatalog({
    toJsonSchema: catalogs
      .map(c => c.options.toJsonSchema)
      .filter(Boolean)
      .at(-1),
    components: Object.assign({}, ...catalogs.map(c => c.components)),
    actions: Object.assign({}, ...catalogs.map(c => c.actions)),
  })
}
