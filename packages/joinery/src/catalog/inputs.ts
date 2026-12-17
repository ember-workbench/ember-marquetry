import { z } from 'zod'
import type { CatalogContext } from '../options.ts'
import type { Definitions } from '../types.ts'

/** The props that each control has. Each control has a label, so it has an accessible name. */
export const control = {
  label: z.string().describe('The label of the control.'),
  hideLabel: z.boolean().optional().describe('True to keep the label for screen readers only.'),
  description: z.string().optional().describe('Help text below the control.'),
  error: z.string().optional().describe('An error message. It makes the control not valid.'),
  disabled: z.boolean().optional(),
}

/** One option of a control that offers a list: RadioGroup, NativeSelect, Combobox, ToggleGroup. */
const option = z.strictObject({
  value: z.string().min(1),
  label: z.string(),
  disabled: z.boolean().optional(),
})

function inputsPart1(context: CatalogContext) {
  return {
    Button: {
      description: 'A button. Its `press` event starts an action.',
      props: z.strictObject({
        label: z.string().describe('The text. With an icon size, the accessible name.'),
        variant: z
          .enum(['default', 'outline', 'secondary', 'ghost', 'destructive', 'link'])
          .optional(),
        size: z
          .enum(['default', 'xs', 'sm', 'lg', 'icon', 'icon-xs', 'icon-sm', 'icon-lg'])
          .optional()
          .describe('An icon size shows the icon only.'),
        icon: context.icon.optional(),
        iconPosition: z.enum(['start', 'end']).optional(),
        disabled: z.boolean().optional(),
      }),
      events: ['press'],
    },
    Input: {
      description: 'A text field of one line.',
      props: z.strictObject({
        ...control,
        value: z.string().optional().describe('Bind it with $bind.'),
        type: z
          .enum(['text', 'email', 'password', 'number', 'search', 'tel', 'url', 'date', 'time'])
          .optional(),
        placeholder: z.string().optional(),
        required: z.boolean().optional(),
        readOnly: z.boolean().optional(),
      }),
      events: ['change'],
    },
  } satisfies Definitions
}

function inputsPart2() {
  return {
    Select: {
      description: 'A list of options in a popup. The user selects one.',
      props: z.strictObject({
        ...control,
        value: z.string().optional().describe('The value of the selected option. Bind it.'),
        options: z
          .array(
            z.strictObject({
              value: z.string().min(1),
              label: z.string(),
              disabled: z.boolean().optional(),
            }),
          )
          .describe('The options.'),
        placeholder: z.string().optional(),
        required: z.boolean().optional(),
        size: z.enum(['default', 'sm']).optional(),
      }),
      events: ['change'],
    },
    ButtonGroup: {
      description: 'A row or a column of related buttons. Its children are Button elements.',
      props: z.strictObject({
        label: z.string().describe('The accessible name of the group.'),
        orientation: z.enum(['horizontal', 'vertical']).optional(),
      }),
      children: true,
    },
    Textarea: {
      description: 'A text field of many lines.',
      props: z.strictObject({
        ...control,
        value: z.string().optional().describe('Bind it with $bind.'),
        placeholder: z.string().optional(),
        rows: z.number().int().min(1).max(40).optional(),
        required: z.boolean().optional(),
        readOnly: z.boolean().optional(),
      }),
      events: ['change'],
    },
  } satisfies Definitions
}

function inputsPart3() {
  return {
    Checkbox: {
      description: 'A box that the user checks or clears, with a label beside it.',
      props: z.strictObject({
        ...control,
        checked: z.boolean().optional().describe('Bind it with $bind.'),
        required: z.boolean().optional(),
      }),
      events: ['change'],
    },
    Switch: {
      description: 'A switch that turns a setting on or off, with a label beside it.',
      props: z.strictObject({
        ...control,
        checked: z.boolean().optional().describe('Bind it with $bind.'),
        required: z.boolean().optional(),
        size: z.enum(['default', 'sm']).optional(),
      }),
      events: ['change'],
    },
    RadioGroup: {
      description:
        'A list of options. The user selects one. Use it for a few options that all show.',
      props: z.strictObject({
        ...control,
        value: z.string().optional().describe('The value of the selected option. Bind it.'),
        options: z.array(option).min(1),
        required: z.boolean().optional(),
        orientation: z.enum(['horizontal', 'vertical']).optional(),
      }),
      events: ['change'],
    },
  } satisfies Definitions
}

function inputsPart4() {
  return {
    NativeSelect: {
      description: 'The select control of the browser. Use it for a long list on a phone.',
      props: z.strictObject({
        ...control,
        value: z.string().optional().describe('The value of the selected option. Bind it.'),
        options: z.array(option).min(1),
        placeholder: z.string().optional().describe('An option with no value, at the top.'),
        required: z.boolean().optional(),
        size: z.enum(['default', 'sm']).optional(),
      }),
      events: ['change'],
    },
    Combobox: {
      description:
        'A text field with a list of options. The text filters the options. Use it for a long list.',
      props: z.strictObject({
        ...control,
        value: z.string().optional().describe('The value of the selected option. Bind it.'),
        options: z.array(option).min(1),
        placeholder: z.string().optional(),
        required: z.boolean().optional(),
      }),
      events: ['change'],
    },
    Slider: {
      description: 'A handle that the user moves along a track to select a number.',
      props: z.strictObject({
        ...control,
        value: z.number().optional().describe('Bind it with $bind.'),
        min: z.number().optional().describe('Default: 0.'),
        max: z.number().optional().describe('Default: 100.'),
        step: z.number().positive().optional().describe('Default: 1.'),
        orientation: z.enum(['horizontal', 'vertical']).optional(),
      }),
      events: ['change'],
    },
  } satisfies Definitions
}

function inputsPart5(context: CatalogContext) {
  return {
    Toggle: {
      description: 'A button that is on or off, such as Bold in a text editor.',
      props: z.strictObject({
        label: z.string().describe('The text. With hideLabel, the accessible name.'),
        hideLabel: z.boolean().optional().describe('True to show the icon only.'),
        icon: context.icon.optional(),
        pressed: z.boolean().optional().describe('Bind it with $bind.'),
        variant: z.enum(['default', 'outline']).optional(),
        size: z.enum(['default', 'sm', 'lg']).optional(),
        disabled: z.boolean().optional(),
      }),
      events: ['change'],
    },
    ToggleGroup: {
      description:
        'A row of toggle buttons. With type "single", one or none is on. With type "multiple", each is on or off.',
      props: z.strictObject({
        ...control,
        type: z.enum(['single', 'multiple']),
        value: z
          .union([z.string(), z.array(z.string())])
          .optional()
          .describe('A string for "single", a list of strings for "multiple". Bind it.'),
        options: z.array(option.extend({ icon: context.icon.optional() })).min(1),
        variant: z.enum(['default', 'outline']).optional(),
        size: z.enum(['default', 'sm', 'lg']).optional(),
        orientation: z.enum(['horizontal', 'vertical']).optional(),
      }),
      events: ['change'],
    },
  } satisfies Definitions
}

function inputsPart6() {
  return {
    InputOTP: {
      description: 'A field for a one-time code, with one box for each character.',
      props: z.strictObject({
        ...control,
        value: z.string().optional().describe('Bind it with $bind.'),
        maxLength: z.number().int().min(3).max(10).describe('The number of characters.'),
        pattern: z
          .enum(['digits', 'alphanumeric'])
          .optional()
          .describe('The characters that the code can have. Default: digits.'),
        required: z.boolean().optional(),
      }),
      events: ['change', 'complete'],
    },
    Calendar: {
      description: 'A calendar of one month. The user selects one day.',
      props: z.strictObject({
        ...control,
        value: z.iso.date().optional().describe('The selected day, as YYYY-MM-DD. Bind it.'),
        month: z.iso
          .date()
          .optional()
          .describe(
            'A day of the month to show first, as YYYY-MM-DD. Default: the value or today.',
          ),
      }),
      events: ['change'],
    },
  } satisfies Definitions
}

/** The buttons and the form controls. A control binds its value with $bind. */
export function inputsDefinitions(context: CatalogContext) {
  return {
    ...inputsPart1(context),
    ...inputsPart2(),
    ...inputsPart3(),
    ...inputsPart4(),
    ...inputsPart5(context),
    ...inputsPart6(),
  }
}

export type InputsDefinitions = ReturnType<typeof inputsDefinitions>
