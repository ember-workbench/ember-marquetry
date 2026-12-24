import type { Issue, Repair, Spec } from '@ember-marquetry/core'
import type { MarquetryError } from '@ember-marquetry/ember'
import { describe, expect, it } from 'vitest'
import { json, problems, specTree, type InspectorCatalog } from '../src/model.ts'

const spec = (root: unknown, elements: Record<string, unknown> = {}): Spec =>
  ({ root, elements, state: {} }) as Spec

describe('specTree', () => {
  const leaf = { slot: undefined, missing: false, cycle: false, children: [] }

  it('gives no node for a spec with no root', () => {
    expect(specTree(spec(null))).toEqual([])
  })

  it('gives the children, then the slots', () => {
    const elements = {
      a: { type: 'Card', slots: { footer: ['c'], bad: 5 }, children: ['b', 7] },
      b: { type: 'Text' },
      c: { type: 'Button' },
    }
    expect(specTree(spec('a', elements))).toEqual([
      {
        ...leaf,
        id: 'a',
        type: 'Card',
        children: [
          { ...leaf, id: 'b', type: 'Text' },
          { ...leaf, id: 'c', type: 'Button', slot: 'footer' },
        ],
      },
    ])
  })

  it('stops at a cycle', () => {
    const elements = { a: { type: 'Stack', children: ['a'] } }
    expect(specTree(spec('a', elements))).toEqual([
      {
        ...leaf,
        id: 'a',
        type: 'Stack',
        children: [{ ...leaf, id: 'a', type: 'Stack', cycle: true }],
      },
    ])
  })

  it('marks an id with no element, also a name that each object has', () => {
    for (const id of ['x', 'constructor', '__proto__']) {
      expect(specTree(spec(id))).toEqual([{ ...leaf, id, type: '', missing: true }])
    }
  })
})

describe('problems', () => {
  const calls: unknown[] = []
  const catalog = (issues: Partial<Issue>[], repairs: Repair[]) =>
    ({
      validate: (_spec: Spec, options: unknown) => (calls.push(['validate', options]), issues),
      repair: (_spec: Spec, options: unknown) => (calls.push(['repair', options]), { repairs }),
    }) as unknown as InspectorCatalog

  it('gives no problem for a spec with no other source', () => {
    expect(problems({ spec: spec('a') })).toEqual([])
  })

  it('gives the stream, the validation, the repairs, then the render errors', () => {
    const repairs: Repair[] = [
      { kind: 'removed-prop', elementId: 'a', prop: 'x', from: 1 },
      { kind: 'coerced-prop', elementId: 'a', prop: 'n', from: '1', to: 1 },
      { kind: 'removed-child', elementId: 'a', child: 'b' },
      { kind: 'removed-slot', elementId: 'a', slot: 's' },
      { kind: 'removed-event', elementId: 'a', event: 'click' },
      { kind: 'removed-action', elementId: 'a', event: 'click', action: 'go' },
    ]
    const issues = [{ elementId: 'a', message: 'No type' }, { message: 'No root' }]
    const errors = [
      { code: 'c1', message: 'm1', elementId: 'a', action: 'go' },
      { code: 'c2', message: 'm2', action: 'go' },
      { code: 'c3', message: 'm3' },
    ] as unknown as MarquetryError[]
    const found = problems({
      spec: spec('a'),
      catalog: catalog(issues, repairs),
      streamErrors: [{ line: 3, message: 'bad', source: '{' }] as never,
      errors,
    })
    expect(found.map(p => [p.source, p.where, p.message])).toEqual([
      ['Stream', 'line 3', 'bad'],
      ['Validation', 'a', 'No type'],
      ['Validation', 'spec', 'No root'],
      ['Repair', 'a', 'Removed the prop "x"'],
      ['Repair', 'a', 'Changed the prop "n" from "1" to 1'],
      ['Repair', 'a', 'Removed the child "b"'],
      ['Repair', 'a', 'Removed the slot "s"'],
      ['Repair', 'a', 'Removed the event "click"'],
      ['Repair', 'a', 'Removed the action "go" of the event "click"'],
      ['Render', 'a', 'c1: m1'],
      ['Render', 'go', 'c2: m2'],
      ['Render', '', 'c3: m3'],
    ])
  })

  it('accepts a partial spec only while the stream is open', () => {
    calls.length = 0
    problems({ spec: spec('a'), catalog: catalog([], []), streaming: true })
    problems({ spec: spec('a'), catalog: catalog([], []) })
    expect(calls).toEqual([
      ['validate', { partial: true }],
      ['repair', { partial: true }],
      ['validate', { partial: false }],
      ['repair', { partial: false }],
    ])
  })
})

describe('json', () => {
  it('gives the word undefined for undefined', () => {
    expect(json(undefined)).toBe('undefined')
    expect(json({ a: 1 })).toBe('{\n  "a": 1\n}')
  })
})
