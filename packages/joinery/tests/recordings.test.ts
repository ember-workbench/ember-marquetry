import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { compileSpec, defineCatalog } from '@ember-marquetry/core'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { chartDefinitions } from '../src/add-ons/chart/catalog.ts'
import { chatDefinitions } from '../src/catalog/chat.ts'
import { displayDefinitions } from '../src/catalog/display.ts'
import { inputsDefinitions } from '../src/catalog/inputs.ts'
import { layoutDefinitions } from '../src/catalog/layout.ts'
import { menusDefinitions } from '../src/catalog/menus.ts'
import { overlaysDefinitions } from '../src/catalog/overlays.ts'
import { validateGridAreas } from '../src/grid-check.ts'
import { catalogContext } from '../src/options.ts'

const context = catalogContext()
// The catalog of the demo: the Joinery catalog, the chart add-on and the actions of the demo app.
const catalog = defineCatalog({
  components: {
    ...layoutDefinitions(context),
    ...displayDefinitions(context),
    ...inputsDefinitions(context),
    ...overlaysDefinitions(context),
    ...menusDefinitions(context),
    ...chatDefinitions(context),
    ...chartDefinitions(),
  },
  actions: {
    createAccount: {
      description: 'Creates the account.',
      params: z.strictObject({ name: z.string(), email: z.string(), plan: z.string() }),
    },
  },
})

interface Recording {
  format: string
  version: number
  source: string
  prompt: string
  chunks: { at: number; text: string }[]
}

const dir = join(import.meta.dirname, '../../../recordings')
const recordings = readdirSync(dir)
  .filter(file => file.endsWith('.json'))
  .map(file => {
    const recording = JSON.parse(readFileSync(join(dir, file), 'utf8')) as Recording
    return { file, recording, ...compileSpec(recording.chunks.map(chunk => chunk.text).join('')) }
  })

const FORMS = ['Form', 'Field', 'Fieldset']
/** `packages/formwright/tests/recordings.test.ts` checks the spec of a recording with a form. */
const withoutForm = recordings.filter(
  ({ spec }) => !Object.values(spec.elements).some(({ type }) => FORMS.includes(String(type))),
)

describe('the recordings', () => {
  it('exist', () => {
    expect(withoutForm.length).toBeGreaterThan(0)
  })

  for (const { file, recording } of recordings) {
    it(`${file} is a recording`, () => {
      expect(recording.format).toBe('marquetry-recording')
      expect(recording.version).toBe(1)
      expect(['model', 'scripted']).toContain(recording.source)
      expect(recording.prompt).toBeTruthy()
      const times = recording.chunks.map(chunk => chunk.at)
      expect(times).toEqual([...times].sort((a, b) => a - b))
    })
  }

  for (const { file, spec, errors } of withoutForm) {
    it(`the spec of ${file} fits the catalog`, () => {
      expect(errors).toEqual([])
      expect(catalog.validate(spec)).toEqual([])
      expect(validateGridAreas(spec)).toEqual([])
    })
  }
})
