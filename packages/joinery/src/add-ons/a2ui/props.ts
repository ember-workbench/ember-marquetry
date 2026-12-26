import type { StandardSchema } from '@ember-marquetry/core'
import type { MarquetryComponentSignature } from '@ember-marquetry/ember'
import { modifier } from 'ember-modifier'
import type { DisplayDefinitions } from '../../catalog/display.ts'
import type { InputsDefinitions } from '../../catalog/inputs.ts'
import type { LayoutDefinitions } from '../../catalog/layout.ts'
import type { Definitions } from '../../types.ts'
import type { A2uiDefinitions } from './catalog.ts'

type Args = MarquetryComponentSignature['Args']
type Props<D extends Definitions, Name extends keyof D> =
  D[Name]['props'] extends StandardSchema<infer Output> ? Output : never
type A2ui<Name extends keyof A2uiDefinitions> = Props<A2uiDefinitions, Name>

/** Sets the flex-grow of a component in a Row or a Column from its `weight`. */
export const grow = modifier((element: Element, [weight]: [number | undefined]) => {
  if (weight === undefined) return
  if (!(element instanceof HTMLElement || element instanceof SVGElement)) return
  element.style.flexGrow = String(weight)
  return () => element.style.removeProperty('flex-grow')
})

const JUSTIFY = {
  start: 'start',
  center: 'center',
  end: 'end',
  spaceBetween: 'between',
  spaceAround: 'around',
  spaceEvenly: 'evenly',
  // In a flex container, `justify-content: stretch` is the same as `start`.
  stretch: 'start',
} as const

type Stack = Props<LayoutDefinitions, 'Stack'>

/** The props of the Joinery `Stack` for a Row or a Column. */
export function stackProps(
  direction: 'row' | 'column',
  props: A2ui<'Row'> | A2ui<'Column'>,
): Stack {
  return {
    direction,
    align: props.align ?? 'stretch',
    justify: JUSTIFY[props.justify ?? 'start'],
  }
}

/** The props of the Joinery `Stack` for a List. */
export function listProps(props: A2ui<'List'>): Stack {
  return { direction: props.direction === 'horizontal' ? 'row' : 'column', align: props.align }
}

export const NO_CARD_PROPS: Props<DisplayDefinitions, 'Card'> = {}

export const separatorProps = (props: A2ui<'Divider'>): Props<DisplayDefinitions, 'Separator'> => ({
  orientation: props.axis,
})

type Inputs<Name extends keyof InputsDefinitions> = Props<InputsDefinitions, Name>
type Control = { label?: string; accessibility?: { label?: string; description?: string } }

/**
 * The label, the hidden label and the help text of a Joinery control. Without a label, the
 * accessibility label is the label for screen readers only.
 */
export function field(props: Control) {
  return {
    label: props.label ?? props.accessibility?.label ?? '',
    hideLabel: !props.label,
    description: props.accessibility?.description,
  }
}

const INPUT_TYPE = { number: 'number', obscured: 'password' } as const

export const isLongText = (props: A2ui<'TextField'>): boolean => props.variant === 'longText'

export const inputProps = (props: A2ui<'TextField'>): Inputs<'Input'> => ({
  ...field(props),
  value: props.value,
  type:
    props.variant === 'number' || props.variant === 'obscured' ? INPUT_TYPE[props.variant] : 'text',
})

export const textareaProps = (props: A2ui<'TextField'>): Inputs<'Textarea'> => ({
  ...field(props),
  value: props.value,
})

export const checkboxProps = (props: A2ui<'CheckBox'>): Inputs<'Checkbox'> => ({
  ...field(props),
  checked: props.value,
})

export const sliderProps = (props: A2ui<'Slider'>): Inputs<'Slider'> => {
  const min = props.min ?? 0
  return {
    ...field(props),
    min,
    max: props.max,
    value: props.value,
    // A2UI has no step, and its value is a number, not an integer: 100 steps in the range.
    step: (props.max - min) / 100 || 1,
  }
}

/** True when the ChoicePicker shows as a RadioGroup: one value, as a list of options. */
export const isRadio = (props: A2ui<'ChoicePicker'>): boolean =>
  props.variant !== 'multipleSelection' && props.displayStyle !== 'chips'

export const radioProps = (props: A2ui<'ChoicePicker'>): Inputs<'RadioGroup'> => ({
  ...field(props),
  options: props.options,
  value: props.value?.[0],
})

export const toggleProps = (props: A2ui<'ChoicePicker'>): Inputs<'ToggleGroup'> => {
  const multiple = props.variant === 'multipleSelection'
  return {
    ...field(props),
    type: multiple ? 'multiple' : 'single',
    options: props.options,
    value: multiple ? props.value : props.value?.[0],
    variant: 'outline',
    orientation: props.displayStyle === 'chips' ? 'horizontal' : 'vertical',
  }
}

/** A list of one value, or an empty list for no value. */
const listOf = (value: unknown): unknown[] => (value === '' || value == null ? [] : [value])

/**
 * The A2UI value of a ChoicePicker is a list. A Joinery control with one value writes a string,
 * and "" for no value.
 */
export const writeList =
  (update: Args['update']): Args['update'] =>
  (prop, value) =>
    update(prop, Array.isArray(value) ? value : listOf(value))

/** Writes the Joinery prop `from` to the binding of the A2UI prop `to`. */
export const writeAs =
  (update: Args['update'], to: string): Args['update'] =>
  (_prop, value) =>
    update(to, value)

/** The bindings with the binding of the A2UI prop `from` also under the Joinery name `to`. */
export function bindAs(bindings: Args['bindings'], from: string, to: string): Args['bindings'] {
  return Object.hasOwn(bindings, from) ? { ...bindings, [to]: bindings[from]! } : bindings
}

const ZONE = /(?:Z|[+-]\d{2}:\d{2})$/i

/**
 * Reports a value with a time zone, because the input of the browser shows the time with no
 * zone. It renders nothing. `@report` sends each message one time only.
 */
export function reportZone(report: Args['report'], value: string | undefined): undefined {
  if (value?.includes('T') && ZONE.test(value)) {
    report(`The value "${value}" has a time zone. The input shows the time with no time zone.`)
  }
  return undefined
}

export type DateTimeType = 'date' | 'time' | 'datetime-local'

export function dateTimeType(props: A2ui<'DateTimeInput'>): DateTimeType {
  if (props.enableDate && props.enableTime) return 'datetime-local'
  return props.enableTime ? 'time' : 'date'
}

/**
 * The part of an ISO 8601 value that the input shows: `2026-06-01T09:30:00Z` is `2026-06-01`
 * for a date, `09:30` for a time and `2026-06-01T09:30` for both. The input writes its own
 * value, which is ISO 8601 with no time zone.
 */
export function inputValue(value: string | undefined, type: DateTimeType): string | undefined {
  if (!value) return value
  if (type === 'date') return value.slice(0, 10)
  if (type === 'time') return (value.includes('T') ? value.split('T')[1]! : value).slice(0, 5)
  return value.slice(0, 16)
}

export type { A2ui }
