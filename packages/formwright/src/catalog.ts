import { defineCatalog, type StandardSchema } from '@ember-marquetry/core'
import { z } from 'zod'

/**
 * The control names that `@ember-joinery/formwright` registers (`joineryControls`). A unit
 * test in the test app keeps this list equal to the bridge.
 */
export const CONTROL_NAMES = [
  'input',
  'text',
  'email',
  'password',
  'search',
  'tel',
  'url',
  'color',
  'date',
  'datetime',
  'time',
  'number',
  'textarea',
  'currency',
  'select',
  'native-select',
  'combobox',
  'checkbox',
  'checkbox-group',
  'radio',
  'switch',
  'toggle',
  'toggle-group',
  'slider',
  'range',
  'rating',
  'input-otp',
  'date-picker',
] as const

export type ControlName = (typeof CONTROL_NAMES)[number]

const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype'])

const dotPath = z
  .string()
  .regex(/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/, { error: 'Use a dot path of names' })
  .refine(path => !path.split('.').some(key => FORBIDDEN.has(key)), {
    error: 'The path names a part of the prototype',
  })

const count = z.number().int().min(0)

const formProps = z.strictObject({
  name: z.string().optional().describe('A name for the form. Default: the element id.'),
  title: z.string().optional().describe('A heading above the fields.'),
  description: z.string().optional().describe('A line of text below the title.'),
  submitLabel: z.string().describe('The text of the submit button.'),
  resetLabel: z.string().optional().describe('The text of a reset button. Without it, no button.'),
  layout: z
    .enum(['vertical', 'horizontal', 'responsive'])
    .optional()
    .describe(
      'Where each label goes: above the control, beside it, or by the width. Default: each control decides.',
    ),
  model: z
    .record(z.string(), z.unknown())
    .describe(
      'The data of the form. Bind it to an object in the state: { "$bind": "/signup" }. The form edits a copy, and writes it to the state on a valid submit.',
    ),
  schema: z
    .record(z.string(), z.unknown())
    .optional()
    .describe(
      'A JSON Schema for the whole model. Supported: type, required, properties, items, enum, const, minLength, maxLength, minimum, maximum, multipleOf, minItems, maxItems, uniqueItems and format (email, uri, date, date-time, time). Not supported: pattern, $ref, allOf, anyOf, oneOf.',
    ),
  disabled: z.boolean().optional(),
})

/** The props of `Form`. `validator` is the validator that the spec names. */
export type FormProps = z.output<typeof formProps> & { validator?: StandardSchema | undefined }

function formDefinition(validators: Readonly<Record<string, StandardSchema>> | undefined) {
  const names = Object.keys(validators ?? {})
  const props: StandardSchema<FormProps> =
    validators && names.length > 0
      ? formProps.extend({
          validator: z
            .enum(names as [string, ...string[]])
            .optional()
            .transform(name => (name === undefined ? undefined : validators[name]))
            .describe('The name of a validator of the app. It runs before the schema.'),
        })
      : formProps

  return {
    description:
      'A form that edits an object in the state. Its children are Field, Fieldset and layout parts. Validation runs on submit: the validator of the app, then the schema, then the rules of each Field. Events: submit (the data is valid and is in the state), reset, invalid.',
    props,
    children: true as const,
    events: ['submit', 'reset', 'invalid'],
  }
}

function fieldDefinition() {
  return {
    description:
      'One labelled control of the nearest Form. "for" is a dot path in the model of the form. The rule props validate the value.',
    props: z.strictObject({
      for: dotPath.describe('The dot path of the value in the model: "email", "address.city".'),
      label: z.string(),
      hint: z.string().optional().describe('A line of help below the control.'),
      placeholder: z.string().optional(),
      control: z.enum(CONTROL_NAMES).optional().describe('The control. Default: input.'),
      options: z
        .array(
          z.strictObject({
            value: z.union([z.string(), z.number(), z.boolean()]),
            label: z.string(),
          }),
        )
        .optional()
        .describe(
          'The choices of select, native-select, combobox, radio, checkbox-group and toggle-group. The model gets the value.',
        ),
      required: z.boolean().optional(),
      min: z
        .union([z.number(), z.string()])
        .optional()
        .describe('The smallest number. A text bound, such as a date, goes to the control only.'),
      max: z
        .union([z.number(), z.string()])
        .optional()
        .describe('The largest number. A text bound, such as a date, goes to the control only.'),
      step: z.number().positive().optional().describe('The step of a number control.'),
      minLength: count.optional(),
      maxLength: count.optional(),
      format: z.enum(['email', 'uri', 'date', 'date-time', 'time']).optional(),
      disabled: z.boolean().optional(),
      readonly: z.boolean().optional(),
    }),
  }
}

function fieldsetDefinition() {
  return {
    description:
      'A group of Field children under a legend, in a Form. It only groups them: each Field still uses a full path from the model of the form.',
    props: z.strictObject({ legend: z.string() }),
    children: true as const,
  }
}

function definitions(validators: Readonly<Record<string, StandardSchema>> | undefined) {
  return {
    Form: formDefinition(validators),
    Field: fieldDefinition(),
    Fieldset: fieldsetDefinition(),
  }
}

export interface FormwrightCatalogOptions {
  /** The validators of the app, by name. A `Form` names one with its `validator` prop. */
  validators?: Readonly<Record<string, StandardSchema>>
}

/** Makes the form catalog. With `validators`, the `validator` prop of `Form` names one. */
export function createFormwrightCatalog(options: FormwrightCatalogOptions = {}) {
  return defineCatalog({ components: definitions(options.validators) })
}

/** The form catalog with no validators of the app. */
export const formwrightCatalog = createFormwrightCatalog()

export type FormwrightCatalog = typeof formwrightCatalog
