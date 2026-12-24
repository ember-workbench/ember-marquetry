import { A2UI_EVENT, A2UI_OPEN_URL } from '@ember-marquetry/a2ui'
import type { ActionDefinition, ComponentDefinition } from '@ember-marquetry/core'
import { z } from 'zod'
import type { CatalogContext } from '../../options.ts'
import type { Definitions } from '../../types.ts'
import { A2UI_ICONS, type A2uiIconName } from './icons.ts'

/*
 * The A2UI v0.9.1 basic catalog, for the specs that `@ember-marquetry/a2ui` makes. The sources:
 *
 *   https://a2ui.org/specification/v0.9.1-a2ui/ (the specification; v0.9-a2ui/ goes there)
 *   https://a2ui.org/specification/v0.9.1-basic-catalog-implementation-guide/ (the guide and
 *   basic_catalog.json, $id https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json)
 *
 * The props are what the converter writes: `tabs` titles in `props.tabs`, the Modal `trigger`
 * and `content` in slots, `child` and `children` as children, `action` as `on.action`. A prop
 * that the components cannot show is not in a schema, so `catalog.validate` reports it.
 */

/** The component names of the A2UI basic catalog. */
export const BASIC_CATALOG = [
  'Text',
  'Image',
  'Icon',
  'Video',
  'AudioPlayer',
  'Row',
  'Column',
  'List',
  'Card',
  'Tabs',
  'Modal',
  'Divider',
  'Button',
  'TextField',
  'CheckBox',
  'ChoicePicker',
  'Slider',
  'DateTimeInput',
] as const

const weight = z
  .number()
  .optional()
  .describe('The flex-grow of the component in a Row or a Column.')

/** `accessibility` of a component that is not a control: an accessible name. */
const named = z
  .strictObject({ label: z.string().optional().describe('The accessible name.') })
  .optional()

/** `accessibility` of a control: a name when there is no `label`, and help text. */
const control = z
  .strictObject({
    label: z.string().optional().describe('The accessible name, when there is no label.'),
    description: z.string().optional().describe('Help text below the control.'),
  })
  .optional()

/** A control with no visible label must have `accessibility.label`. */
const hasName = (props: { label?: string; accessibility?: { label?: string } | undefined }) =>
  Boolean(props.label || props.accessibility?.label)
const NO_NAME = { error: 'The control needs a label or an accessibility label' }

const justify = z
  .enum(['start', 'center', 'end', 'spaceBetween', 'spaceAround', 'spaceEvenly', 'stretch'])
  .optional()
  .describe('The position on the main axis. Default: start.')
const align = z
  .enum(['start', 'center', 'end', 'stretch'])
  .optional()
  .describe('The position on the cross axis. Default: stretch.')

const iconNames = Object.keys(A2UI_ICONS) as [A2uiIconName, ...A2uiIconName[]]

function textDefinition() {
  return {
    description: 'Text. The h1 to h5 variants are headings.',
    props: z.strictObject({
      text: z.string(),
      variant: z.enum(['h1', 'h2', 'h3', 'h4', 'h5', 'caption', 'body']).optional(),
      weight,
    }),
  } satisfies ComponentDefinition
}

function imageDefinition(context: CatalogContext) {
  return {
    description: 'An image from a URL.',
    props: z.strictObject({
      url: context.mediaUrl,
      description: z.string().optional().describe('The text alternative of the image.'),
      fit: z.enum(['contain', 'cover', 'fill', 'none', 'scaleDown']).optional(),
      variant: z
        .enum(['icon', 'avatar', 'smallFeature', 'mediumFeature', 'largeFeature', 'header'])
        .optional(),
      accessibility: named,
      weight,
    }),
  } satisfies ComponentDefinition
}

function iconDefinition() {
  return {
    description: 'An icon from the list of names.',
    props: z.strictObject({ name: z.enum(iconNames), accessibility: named, weight }),
  } satisfies ComponentDefinition
}

function videoDefinition(context: CatalogContext) {
  return {
    description: 'A video player.',
    props: z.strictObject({ url: context.mediaUrl, accessibility: named, weight }),
  } satisfies ComponentDefinition
}

function audioPlayerDefinition(context: CatalogContext) {
  return {
    description: 'An audio player.',
    props: z.strictObject({
      url: context.mediaUrl,
      description: z.string().optional().describe('A title or a summary of the audio.'),
      accessibility: named,
      weight,
    }),
  } satisfies ComponentDefinition
}

function rowDefinition() {
  return {
    description: 'Puts its children in a row.',
    props: z.strictObject({ justify, align, accessibility: named, weight }),
    children: true,
  } satisfies ComponentDefinition
}

function columnDefinition() {
  return {
    description: 'Puts its children in a column.',
    props: z.strictObject({ justify, align, accessibility: named, weight }),
    children: true,
  } satisfies ComponentDefinition
}

function listDefinition() {
  return {
    description: 'A list of children that scrolls.',
    props: z.strictObject({
      direction: z.enum(['vertical', 'horizontal']).optional(),
      align,
      accessibility: named,
      weight,
    }),
    children: true,
  } satisfies ComponentDefinition
}

function cardDefinition() {
  return {
    description: 'A card around its child.',
    props: z.strictObject({ accessibility: named, weight }),
    children: true,
  } satisfies ComponentDefinition
}

function tabsDefinition() {
  return {
    description: 'Tabs. Each child is the panel of the tab with the same position.',
    props: z.strictObject({
      tabs: z.array(z.strictObject({ title: z.string() })).min(1),
      accessibility: named,
      weight,
    }),
    children: true,
  } satisfies ComponentDefinition
}

function modalDefinition() {
  return {
    description: 'A dialog. The trigger slot opens it. The content slot is in the dialog.',
    props: z.strictObject({ accessibility: named, weight }),
    slots: ['trigger', 'content'],
  } satisfies ComponentDefinition
}

function dividerDefinition() {
  return {
    description: 'A line between parts of the content.',
    props: z.strictObject({ axis: z.enum(['horizontal', 'vertical']).optional(), weight }),
  } satisfies ComponentDefinition
}

function buttonDefinition() {
  return {
    description: 'A button around its child. Its `action` event starts the action.',
    props: z.strictObject({
      variant: z.enum(['default', 'primary', 'borderless']).optional(),
      accessibility: named,
      weight,
    }),
    children: true,
    events: ['action'],
  } satisfies ComponentDefinition
}

function textFieldDefinition() {
  return {
    description: 'A text field. The longText variant has many lines.',
    props: z.strictObject({
      label: z.string(),
      value: z.string().optional(),
      variant: z.enum(['longText', 'number', 'shortText', 'obscured']).optional(),
      accessibility: control,
      weight,
    }),
  } satisfies ComponentDefinition
}

function checkBoxDefinition() {
  return {
    description: 'A checkbox with a label.',
    props: z.strictObject({
      label: z.string(),
      value: z.boolean().optional(),
      accessibility: control,
      weight,
    }),
  } satisfies ComponentDefinition
}

function choicePickerDefinition() {
  return {
    description: 'A list of options. The user selects one, or more with multipleSelection.',
    props: z.strictObject({
      label: z.string().optional(),
      variant: z.enum(['multipleSelection', 'mutuallyExclusive']).optional(),
      options: z.array(z.strictObject({ label: z.string(), value: z.string() })),
      value: z.array(z.string()).optional().describe('The selected values.'),
      displayStyle: z.enum(['checkbox', 'chips']).optional(),
      filterable: z.literal(false).optional().describe('A filter is not supported.'),
      accessibility: control,
      weight,
    }),
  } satisfies ComponentDefinition
}

function sliderDefinition() {
  return {
    description: 'A slider that selects a number.',
    props: z
      .strictObject({
        label: z.string().optional(),
        min: z.number().optional(),
        max: z.number(),
        value: z.number().optional(),
        accessibility: control,
        weight,
      })
      .refine(hasName, NO_NAME),
  } satisfies ComponentDefinition
}

function dateTimeInputDefinition() {
  return {
    description: 'A field for a date, a time, or both, as ISO 8601 text.',
    props: z
      .strictObject({
        label: z.string().optional(),
        value: z.string().optional(),
        enableDate: z.boolean().optional(),
        enableTime: z.boolean().optional(),
        min: z.string().optional(),
        max: z.string().optional(),
        accessibility: control,
        weight,
      })
      .refine(hasName, NO_NAME),
  } satisfies ComponentDefinition
}

/** The components of the A2UI basic catalog: `@ember-marquetry/joinery/a2ui`. */
export function a2uiDefinitions(context: CatalogContext) {
  return {
    Text: textDefinition(),
    Image: imageDefinition(context),
    Icon: iconDefinition(),
    Video: videoDefinition(context),
    AudioPlayer: audioPlayerDefinition(context),
    Row: rowDefinition(),
    Column: columnDefinition(),
    List: listDefinition(),
    Card: cardDefinition(),
    Tabs: tabsDefinition(),
    Modal: modalDefinition(),
    Divider: dividerDefinition(),
    Button: buttonDefinition(),
    TextField: textFieldDefinition(),
    CheckBox: checkBoxDefinition(),
    ChoicePicker: choicePickerDefinition(),
    Slider: sliderDefinition(),
    DateTimeInput: dateTimeInputDefinition(),
  } satisfies Definitions
}

export type A2uiDefinitions = ReturnType<typeof a2uiDefinitions>

/** True for an http or https URL, or a relative URL. */
const isWebUrl = (url: string) => !/^[a-z][a-z\d+.-]*:/i.test(url) || /^https?:/i.test(url)

/** The params of `a2ui.event`: the `A2uiEventParams` of `@ember-marquetry/a2ui`. */
export const a2uiEventParams = z.strictObject({
  name: z.string(),
  surfaceId: z.string(),
  sourceComponentId: z.string(),
  context: z.record(z.string(), z.unknown()).optional(),
})

/** The two actions of the converter. */
export function a2uiActions(context: CatalogContext) {
  return {
    [A2UI_EVENT]: {
      description: 'Sends an A2UI event to the agent.',
      params: a2uiEventParams,
    },
    [A2UI_OPEN_URL]: {
      description: 'Opens an http or https URL.',
      params: z.strictObject({
        url: context.url.refine(isWebUrl, { error: 'The URL is not http or https' }),
      }),
    },
  } satisfies Record<string, ActionDefinition>
}
