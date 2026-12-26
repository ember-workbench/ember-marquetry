import { describe, expect, it } from 'vitest'
import type { Spec } from '@ember-marquetry/core'
import { validateGridAreas } from '../src/grid-check.ts'
import { checkAreas } from '../src/tracks.ts'
import { isSafeMediaUrl, isSafeUrl } from '../src/url.ts'

describe('checkAreas', () => {
  it.each([
    [
      [
        ['a', 'b'],
        ['a', 'b'],
      ],
      null,
    ],
    [
      [
        ['a', '.'],
        ['.', 'b'],
      ],
      null,
    ],
    ['x', 'The areas need one row or more'],
    [[], 'The areas need one row or more'],
    [[[]], 'Each row needs one cell or more'],
    [['a'], 'Each row needs one cell or more'],
    [[['a', 'b'], ['a']], 'Each row needs the same number of cells'],
    [[['a', 'b'], 'ab'], 'Each row needs the same number of cells'],
    [[['a', 'b 1']], '"b 1" is not an area name'],
    [[['a', 1]], '"1" is not an area name'],
    [
      [
        ['a', 'b'],
        ['b', 'a'],
      ],
      'The area "a" is not a rectangle',
    ],
    [[['a', '.', 'a']], 'The area "a" is not a rectangle'],
    [
      [
        ['a', 'a'],
        ['a', '.'],
      ],
      'The area "a" is not a rectangle',
    ],
  ])('%j gives %j', (rows, expected) => {
    expect(checkAreas(rows)).toBe(expected)
  })
})

describe('url checks', () => {
  const hosts = { hosts: ['example.com', '*.cdn.test'], mediaHosts: ['img.test'] }
  it.each([
    ['/path', true, true],
    ['page?x=1', true, true],
    ['', false, false],
    [' ', false, false],
    [5, false, false],
    ['java\tscript:alert(1)', false, false],
    ['/\\evil.test', false, false],
    ['javascript:alert(1)', false, false],
    ['mailto:a@b.test', true, false],
    ['tel:123', true, false],
    ['https://example.com/a', true, false],
    ['https://other.test/a', false, false],
    ['https://a.cdn.test/a', true, false],
    ['https://cdn.test/a', false, false],
    ['//example.com/a', true, false],
    ['https://img.test/a.png', false, true],
    ['http://:80', false, false],
  ])('%j: link %j, media %j', (value, link, media) => {
    expect(isSafeUrl(value, hosts)).toBe(link)
    expect(isSafeMediaUrl(value, hosts)).toBe(media)
  })

  it('permits each host without a list', () => {
    expect(isSafeUrl('https://any.test/')).toBe(true)
    expect(isSafeMediaUrl('https://any.test/')).toBe(false)
  })
})

describe('validateGridAreas', () => {
  const grid = (areas: unknown): Spec => ({
    root: 'g',
    elements: {
      g: { type: 'GridAreas', props: { areas }, children: ['a', 'missing'] },
      a: { type: 'GridArea', props: { area: 'x' } },
    },
    state: {},
  })
  const issues = (areas: unknown) => validateGridAreas(grid(areas)).map(issue => issue.child)

  it('reports an area that no breakpoint has', () => {
    expect(issues([['y']])).toEqual(['a'])
    expect(issues({ base: [['y']], lg: [['y', 'z']] })).toEqual(['a'])
  })
  it('accepts an area of one breakpoint', () => {
    expect(issues({ base: [['y']], lg: [['y', 'x']] })).toEqual([])
    expect(issues([['x']])).toEqual([])
  })
  it('skips areas that are not plain rows', () => {
    expect(issues({ $state: '/areas' })).toEqual([])
    expect(issues({})).toEqual([])
    expect(issues('x')).toEqual([])
    expect(issues(null)).toEqual([])
    expect(issues([['x', 'y'], ['x']])).toEqual([])
  })
  it('skips a breakpoint whose value is not a list of rows', () => {
    for (const areas of [{ base: 5 }, { base: null }, { base: {} }, { md: true }, { base: [5] }]) {
      expect(issues(areas), JSON.stringify(areas)).toEqual([])
    }
  })
})
