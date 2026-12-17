import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { Calendar as JoineryCalendar } from '@ember-joinery/ember'
import type { InputsDefinitions } from '../../catalog/inputs.ts'
import { change } from '../../helpers.ts'
import type { SignatureOf } from '../../types.ts'
import { ControlField } from './control-field.gts'

const pad = (value: number, length = 2): string => String(value).padStart(length, '0')

/**
 * A `YYYY-MM-DD` string as a date at local midnight. `new Date(text)` reads the string as UTC,
 * which gives the day before west of UTC.
 */
export function toDate(text: string | undefined): Date | undefined {
  if (!text) return undefined
  const [year, month, day] = text.split('-').map(Number)
  return new Date(year!, month! - 1, day!)
}

/** A date as a `YYYY-MM-DD` string in the local time zone. */
export function toIso(date: Date): string {
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/**
 * Joinery's Calendar is controlled when it has `@onValueChange` and no `@defaultValue`. So this
 * component keeps the day when the prop has no binding, and always gives `@value`.
 */
export class Calendar extends Component<SignatureOf<InputsDefinitions, 'Calendar'>> {
  /** The day that the user selected without a binding. `null` is a cleared day. */
  @tracked own: string | null | undefined

  get value(): Date | undefined {
    const { bindings, props } = this.args
    const own = Object.hasOwn(bindings, 'value') ? undefined : this.own
    return toDate((own === undefined ? props.value : own) ?? undefined)
  }

  get month(): Date | undefined {
    return toDate(this.args.props.month ?? this.args.props.value)
  }

  select = (value: unknown): void => {
    const day = value instanceof Date ? toIso(value) : null
    this.own = day
    change(this.args.update, this.args.emit, 'value', 'change')(day)
  }

  <template>
    <ControlField
      @id={{@id}}
      @label={{@props.label}}
      @hideLabel={{@props.hideLabel}}
      @description={{@props.description}}
      @error={{@props.error}}
      @disabled={{@props.disabled}}
      ...attributes
      as |control|
    >
      <JoineryCalendar
        id={{control.id}}
        role="group"
        aria-labelledby={{control.labelId}}
        aria-describedby={{control.describedBy}}
        @mode="single"
        @name={{@id}}
        @disabled={{if @props.disabled true}}
        @defaultMonth={{this.month}}
        @value={{this.value}}
        @onValueChange={{this.select}}
      />
    </ControlField>
  </template>
}
