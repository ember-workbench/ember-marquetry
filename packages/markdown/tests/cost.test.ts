import { describe, expect, it } from 'vitest'
import { createMarkdownStream, parseInline, parseMarkdown } from '../src/index'

/** Streams `text` in pushes of 20 characters, as a model does, and gives the time in ms. */
function stream(text: string): number {
  const markdown = createMarkdownStream()
  const start = performance.now()
  for (let at = 0; at < text.length; at += 20) markdown.push(text.slice(at, at + 20))
  return performance.now() - start
}

// Before the fix, each input took 20 s or more. Normal prose of the same size takes less than
// 100 ms. The bound is generous, so a slow machine does not fail, but a quadratic parser does.
const BOUND = 2000

describe('the cost of a parse', () => {
  for (const [name, text] of [
    ['many image openers', '![a]('.repeat(2000)],
    ['many emphasis openers', '*a '.repeat(3400)],
    ['many link openers', '[a]('.repeat(2500)],
    ['many brackets', '['.repeat(10000)],
    // The line goes on after the run, so each push reads the run again.
    ['a heading with many spaces', '# a' + ' '.repeat(10000) + 'b'.repeat(4000)],
    ['a line with many spaces', 'a' + ' '.repeat(10000) + 'b\n' + 'c'.repeat(4000)],
    [
      'a bare URL with much punctuation',
      'http://a.example/' + '.'.repeat(10000) + 'b'.repeat(4000),
    ],
    ['many titles that do not close', '[a](u "'.repeat(1500)],
    ['many angle destinations that do not close', '[a](<'.repeat(2500)],
    ['a bare URL with many parentheses', 'http://a.example/' + ')'.repeat(10000)],
    [
      'many unclosed code spans of different lengths',
      Array.from({ length: 140 }, (_, n) => '`'.repeat(n + 1) + 'a').join(''),
    ],
    ['many quotes', '>'.repeat(10000)],
  ] as const) {
    it(`stays linear for ${name}`, () => {
      expect(stream(text)).toBeLessThan(BOUND)
    })
  }

  it('shows a block over the size limit as plain text', () => {
    const text = '**bold** '.repeat(3000)
    expect(parseMarkdown(text)).toEqual([
      { type: 'paragraph', children: [{ type: 'text', text: text.trim() }] },
    ])
    expect(parseInline('**bold**')).toEqual([
      { type: 'strong', children: [{ type: 'text', text: 'bold' }] },
    ])
  })
})
