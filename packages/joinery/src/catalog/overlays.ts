import type { ComponentDefinition } from '@ember-marquetry/core'
import { z } from 'zod'
import type { CatalogContext } from '../options.ts'
import type { Definitions } from '../types.ts'

function tabsDefinition() {
  return {
    description: 'Tabs. Its children are Tab elements. One tab shows at a time.',
    props: z.strictObject({
      value: z
        .string()
        .optional()
        .describe('The value of the selected tab. Default: the first tab. Bind it.'),
      label: z.string().optional().describe('The accessible name of the list of tabs.'),
      orientation: z.enum(['horizontal', 'vertical']).optional(),
      variant: z.enum(['default', 'line']).optional(),
    }),
    children: true,
    events: ['change'],
  } satisfies ComponentDefinition
}

function tabDefinition() {
  return {
    description: 'One tab of a Tabs: a label, and its children as the panel.',
    props: z.strictObject({
      label: z.string(),
      value: z.string().optional().describe('Default: the id of the element.'),
      disabled: z.boolean().optional(),
    }),
    children: true,
  } satisfies ComponentDefinition
}

function dialogDefinition() {
  return {
    description:
      'A modal dialog. Its children are the content. Put one Button in the `trigger` slot: it opens the dialog. Bind `open` to open or close it from the state.',
    props: z.strictObject({
      title: z.string(),
      description: z.string().optional(),
      open: z.boolean().optional().describe('Bind it with $bind.'),
    }),
    children: true,
    slots: ['trigger', 'footer'],
    events: ['openChange'],
  } satisfies ComponentDefinition
}

function collapsibleDefinition() {
  return {
    description:
      'A panel that opens and closes. Its children are the content. Put one Button in the `trigger` slot: it opens and closes the panel.',
    props: z.strictObject({
      open: z.boolean().optional().describe('Default: false. Bind it with $bind.'),
      disabled: z.boolean().optional(),
    }),
    children: true,
    slots: ['trigger'],
    events: ['openChange'],
  } satisfies ComponentDefinition
}

function accordionDefinition() {
  return {
    description:
      'Headings that each open a section. Its children are AccordionItem elements. Use it for questions and answers, or for long settings.',
    props: z.strictObject({
      type: z
        .enum(['single', 'multiple'])
        .optional()
        .describe('Default: single. single opens one item at a time.'),
      value: z
        .union([z.string(), z.array(z.string())])
        .optional()
        .describe('The value of the open item (single), or a list of values (multiple). Bind it.'),
      orientation: z.enum(['vertical', 'horizontal']).optional(),
      disabled: z.boolean().optional(),
    }),
    children: true,
    events: ['change'],
  } satisfies ComponentDefinition
}

function accordionItemDefinition() {
  return {
    description: 'One item of an Accordion: a title, and its children as the section.',
    props: z.strictObject({
      title: z.string(),
      value: z.string().optional().describe('Default: the id of the element.'),
      disabled: z.boolean().optional(),
    }),
    children: true,
  } satisfies ComponentDefinition
}

function alertDialogDefinition() {
  return {
    description:
      'A modal dialog that asks the user to confirm or cancel an important action. Put one Button in the `trigger` slot. Its `confirm` event starts the action.',
    props: z.strictObject({
      title: z.string().describe('The question, such as "Delete the project?".'),
      description: z.string().optional().describe('What happens after the confirm.'),
      confirmLabel: z.string().describe('The text of the confirm button, such as "Delete".'),
      cancelLabel: z.string().optional().describe('Default: "Cancel".'),
      variant: z
        .enum(['default', 'destructive'])
        .optional()
        .describe('destructive shows a red confirm button.'),
      open: z.boolean().optional().describe('Bind it with $bind.'),
    }),
    slots: ['trigger'],
    events: ['confirm', 'cancel', 'openChange'],
  } satisfies ComponentDefinition
}

function sheetDefinition() {
  return {
    description:
      'A dialog that opens at one edge of the screen. Its children are the content. Put one Button in the `trigger` slot.',
    props: z.strictObject({
      title: z.string(),
      description: z.string().optional(),
      side: z.enum(['top', 'right', 'bottom', 'left']).optional().describe('Default: right.'),
      open: z.boolean().optional().describe('Bind it with $bind.'),
    }),
    children: true,
    slots: ['trigger', 'footer'],
    events: ['openChange'],
  } satisfies ComponentDefinition
}

function drawerDefinition() {
  return {
    description:
      'A panel that opens at one edge of the screen. The user can drag it to close it. Use it on a phone. Its children are the content. Put one Button in the `trigger` slot.',
    props: z.strictObject({
      title: z.string(),
      description: z.string().optional(),
      direction: z.enum(['top', 'right', 'bottom', 'left']).optional().describe('Default: bottom.'),
      open: z.boolean().optional().describe('Bind it with $bind.'),
    }),
    children: true,
    slots: ['trigger', 'footer'],
    events: ['openChange'],
  } satisfies ComponentDefinition
}

function popoverDefinition() {
  return {
    description:
      'A small panel next to its trigger, for a short form or details. Its children are the content. Put one Button in the `trigger` slot.',
    props: z.strictObject({
      title: z.string().optional(),
      description: z.string().optional(),
      side: z.enum(['top', 'right', 'bottom', 'left']).optional().describe('Default: bottom.'),
      align: z.enum(['start', 'center', 'end']).optional().describe('Default: center.'),
      open: z.boolean().optional().describe('Bind it with $bind.'),
    }),
    children: true,
    slots: ['trigger'],
    events: ['openChange'],
  } satisfies ComponentDefinition
}

function tooltipDefinition() {
  return {
    description:
      'A short text that shows when the pointer or the focus is on its trigger. Put one Button in the `trigger` slot.',
    props: z.strictObject({
      text: z.string(),
      side: z.enum(['top', 'right', 'bottom', 'left']).optional().describe('Default: top.'),
      open: z.boolean().optional().describe('Bind it with $bind.'),
    }),
    slots: ['trigger'],
    events: ['openChange'],
  } satisfies ComponentDefinition
}

function hoverCardDefinition() {
  return {
    description:
      'A card that shows a preview when the pointer stays on its trigger. Its children are the content. Put one Button in the `trigger` slot.',
    props: z.strictObject({
      side: z.enum(['top', 'right', 'bottom', 'left']).optional().describe('Default: bottom.'),
      align: z.enum(['start', 'center', 'end']).optional().describe('Default: center.'),
      openDelay: z
        .number()
        .int()
        .min(0)
        .max(5000)
        .optional()
        .describe('In milliseconds. Default: 700.'),
      closeDelay: z
        .number()
        .int()
        .min(0)
        .max(5000)
        .optional()
        .describe('In milliseconds. Default: 300.'),
      open: z.boolean().optional().describe('Bind it with $bind.'),
    }),
    children: true,
    slots: ['trigger'],
    events: ['openChange'],
  } satisfies ComponentDefinition
}

/** The components that show and hide content: tabs, disclosures, dialogs, popups and menus. */
export function overlaysDefinitions(_context: CatalogContext) {
  return {
    Tabs: tabsDefinition(),
    Tab: tabDefinition(),
    Dialog: dialogDefinition(),
    Collapsible: collapsibleDefinition(),
    Accordion: accordionDefinition(),
    AccordionItem: accordionItemDefinition(),
    AlertDialog: alertDialogDefinition(),
    Sheet: sheetDefinition(),
    Drawer: drawerDefinition(),
    Popover: popoverDefinition(),
    Tooltip: tooltipDefinition(),
    HoverCard: hoverCardDefinition(),
  } satisfies Definitions
}

export type OverlaysDefinitions = ReturnType<typeof overlaysDefinitions>
