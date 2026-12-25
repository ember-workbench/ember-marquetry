import { describe, expect, it } from 'vitest'
import { applyPatch, PatchError } from '../src/index'

describe('applyPatch', () => {
  it('adds a key and keeps the input unchanged', () => {
    const doc = { a: { b: 1 }, keep: { x: 1 } }
    const out = applyPatch(doc, { op: 'add', path: '/a/c', value: 2 })
    expect(out).toEqual({ a: { b: 1, c: 2 }, keep: { x: 1 } })
    expect(doc).toEqual({ a: { b: 1 }, keep: { x: 1 } })
  })

  it('shares the branches that the patch does not touch', () => {
    const doc = { a: { b: 1 }, keep: { x: 1 } }
    const out = applyPatch(doc, { op: 'replace', path: '/a/b', value: 2 }) as typeof doc
    expect(out.keep).toBe(doc.keep)
    expect(out.a).not.toBe(doc.a)
  })

  it('inserts into an array, and appends with "-"', () => {
    const doc = { list: [1, 3] }
    expect(applyPatch(doc, { op: 'add', path: '/list/1', value: 2 })).toEqual({ list: [1, 2, 3] })
    expect(applyPatch(doc, { op: 'add', path: '/list/-', value: 4 })).toEqual({ list: [1, 3, 4] })
  })

  it('creates the missing parents of an add, because models send children first', () => {
    expect(applyPatch({}, { op: 'add', path: '/state/user/name', value: 'Ada' })).toEqual({
      state: { user: { name: 'Ada' } },
    })
  })

  it('replaces and removes', () => {
    const doc = { a: 1, list: ['x', 'y'] }
    expect(applyPatch(doc, { op: 'replace', path: '/a', value: 2 })).toEqual({
      a: 2,
      list: ['x', 'y'],
    })
    expect(applyPatch(doc, { op: 'remove', path: '/list/0' })).toEqual({ a: 1, list: ['y'] })
    expect(applyPatch(doc, { op: 'remove', path: '/a' })).toEqual({ list: ['x', 'y'] })
  })

  it('treats a replace of a missing key as an add', () => {
    expect(applyPatch({}, { op: 'replace', path: '/a', value: 1 })).toEqual({ a: 1 })
  })

  it('moves and copies', () => {
    const doc = { a: { v: 1 }, b: {} }
    expect(applyPatch(doc, { op: 'move', from: '/a/v', path: '/b/v' })).toEqual({
      a: {},
      b: { v: 1 },
    })
    expect(applyPatch(doc, { op: 'copy', from: '/a', path: '/b/a' })).toEqual({
      a: { v: 1 },
      b: { a: { v: 1 } },
    })
  })

  it('tests a value, and fails when it differs', () => {
    const doc = { a: { v: [1, 2] } }
    expect(applyPatch(doc, { op: 'test', path: '/a/v', value: [1, 2] })).toBe(doc)
    expect(() => applyPatch(doc, { op: 'test', path: '/a/v', value: [1] })).toThrow(PatchError)
  })

  it('replaces the whole document at the empty path', () => {
    expect(applyPatch({ a: 1 }, { op: 'replace', path: '', value: { b: 2 } })).toEqual({ b: 2 })
  })

  it('fails on a remove of a path that does not exist', () => {
    expect(() => applyPatch({}, { op: 'remove', path: '/a' })).toThrow(PatchError)
  })

  it('fails on an array index that is not valid', () => {
    expect(() => applyPatch({ l: [] }, { op: 'add', path: '/l/5', value: 1 })).toThrow(PatchError)
    expect(() => applyPatch({ l: [] }, { op: 'add', path: '/l/x', value: 1 })).toThrow(PatchError)
  })

  it('refuses keys that can change a prototype', () => {
    expect(() => applyPatch({}, { op: 'add', path: '/__proto__/x', value: 1 })).toThrow(PatchError)
    expect(() => applyPatch({}, { op: 'add', path: '/constructor', value: 1 })).toThrow(PatchError)
  })

  it('fails on an add, a replace or a test with no value', () => {
    for (const op of ['add', 'replace', 'test'] as const) {
      expect(() => applyPatch({ a: 1 }, { op, path: '/a' } as never)).toThrow(
        new PatchError('The operation has no "value"'),
      )
      expect(() => applyPatch({}, { op, path: 'a' } as never)).toThrow(/JSON pointer/)
    }
    expect(applyPatch({ a: 1 }, { op: 'replace', path: '/a', value: undefined })).toEqual({})
  })

  it('fails on an operation that it does not know', () => {
    // @ts-expect-error an operation outside RFC 6902
    expect(() => applyPatch({}, { op: 'explode', path: '/a' })).toThrow(PatchError)
  })
})
