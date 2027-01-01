import { describe, expect, it } from 'vitest'
import { createMarkdownStream, parseMarkdown } from '../src/index'

const sample = [
  '# Report',
  '',
  'The **numbers** for the week:',
  '',
  '| Day | Sales |',
  '| --- | ---: |',
  '| Mon | 10 |',
  '',
  '- one',
  '- two',
  '',
  '```ts',
  'const total = 10',
  '```',
  '',
  '> Done.',
].join('\n')

const nested = [
  'Title',
  '=====',
  '1. first',
  'lazy line',
  '2. second',
  '   - inner **bold',
  '     text**',
  '',
  '   more',
  '',
  '> quote',
  'lazy',
  '> - item',
  '',
  'a | b',
  '--|--',
  '1 | 2',
  'The year',
  '2026. was good',
  '- [link](javascript:x) and <https://a.dev>',
  '```',
  'open code',
].join('\r\n')

describe('createMarkdownStream', () => {
  it('gives the same blocks as parseMarkdown, for each chunk size', () => {
    for (const text of [sample, nested]) {
      const expected = parseMarkdown(text)
      for (const size of [1, 2, 3, 7, 16, 1000]) {
        const stream = createMarkdownStream()
        for (let i = 0; i < text.length; i += size) stream.push(text.slice(i, i + size))
        expect(stream.end().blocks, `chunk size ${size}`).toEqual(expected)
      }
    }
  })

  it('gives the same blocks as parseMarkdown after each chunk', () => {
    for (const text of [sample, nested]) {
      const stream = createMarkdownStream()
      for (let i = 1; i <= text.length; i++) {
        expect(stream.push(text[i - 1]!).blocks, `after ${i} characters`).toEqual(
          parseMarkdown(text.slice(0, i)),
        )
      }
    }
  })

  it('keeps the identity of the blocks that cannot change', () => {
    const stream = createMarkdownStream()
    const first = stream.push('# Title\n\nPara one.\n\nPara')
    expect(first.blocks).toHaveLength(3)
    const second = stream.push(' two.')
    expect(second.blocks[0]).toBe(first.blocks[0])
    expect(second.blocks[1]).toBe(first.blocks[1])
    expect(second.blocks[2]).not.toBe(first.blocks[2])
  })

  it('keeps the identity of a block that becomes final in a later push', () => {
    const stream = createMarkdownStream()
    const first = stream.push('Para one.\n\nPa')
    expect(first.blocks).toHaveLength(2)
    const second = stream.push('ra two.\n\nPara three')
    expect(second.blocks).toHaveLength(3)
    expect(second.blocks[0]).toBe(first.blocks[0])
  })

  it('shows an open code block while it streams, then closes it', () => {
    const stream = createMarkdownStream()
    expect(stream.push('```js\nlet a').blocks).toEqual([
      { type: 'code', lang: 'js', text: 'let a', open: true },
    ])
    expect(stream.push(' = 1\n```').blocks).toEqual([
      { type: 'code', lang: 'js', text: 'let a = 1', open: false },
    ])
  })

  it('changes the last block when later text changes its type', () => {
    const stream = createMarkdownStream()
    expect(stream.push('Title\n').blocks).toMatchObject([{ type: 'paragraph' }])
    expect(stream.push('===\n').blocks).toMatchObject([{ type: 'heading', level: 1 }])
  })

  it('takes a chunk with very many blocks', () => {
    const stream = createMarkdownStream()
    expect(stream.push('a\n\n'.repeat(200_000)).blocks).toHaveLength(200_000)
  })

  it('reports done after end(), and ignores later chunks', () => {
    const stream = createMarkdownStream()
    stream.push('a')
    expect(stream.end().done).toBe(true)
    expect(stream.push('b').blocks).toEqual(parseMarkdown('a'))
  })

  it('does not parse the committed text again', () => {
    // The parser asks about the URL of each link that it reads.
    const read: string[] = []
    const stream = createMarkdownStream({
      isSafeUrl: url => {
        read.push(url)
        return true
      },
    })
    stream.push(Array.from({ length: 2000 }, (_, i) => `[Link](/${i})`).join('\n\n'))
    expect(read).toContain('/0')
    expect(stream.pending.length).toBeLessThan(40)
    read.length = 0
    stream.push(' and more')
    // The last block of the complete lines is not final yet, so the parser reads it again too.
    expect(new Set(read)).toEqual(new Set(['/1998', '/1999']))
  })
})

describe('createMarkdownStream with random documents', () => {
  const pieces = [
    '# Head',
    'Setext',
    '===',
    '---',
    '- item',
    '  - nested',
    '1. one',
    '2) two',
    '   indented',
    '> quote',
    '>',
    'lazy text',
    '```js',
    '~~~',
    '```',
    'a | b',
    '-|-',
    '| 1 | 2 |',
    'plain **bold** and `code`',
    '[link](https://a.dev)',
    '',
    '',
    '    four spaces',
    '* * *',
    '+ plus',
    '- # head',
    '> ```',
    '  ```',
    '- - -',
    '> > deep',
  ]

  /** A small seeded random number generator, so a failure repeats. */
  function random(seed: number) {
    let state = seed
    return () => {
      state = (state * 1103515245 + 12345) % 2147483648
      return state / 2147483648
    }
  }

  it('gives the same blocks as parseMarkdown after each character', () => {
    for (let seed = 1; seed <= 150; seed++) {
      const next = random(seed)
      const lines = Array.from({ length: 4 + Math.floor(next() * 10) }, () => {
        return pieces[Math.floor(next() * pieces.length)]!
      })
      const text = lines.join(next() < 0.3 ? '\r\n' : '\n')
      const stream = createMarkdownStream()
      for (let i = 1; i <= text.length; i++) {
        const got = stream.push(text[i - 1]!).blocks
        expect(got, `seed ${seed}, after ${i} characters of ${JSON.stringify(text)}`).toEqual(
          parseMarkdown(text.slice(0, i)),
        )
      }
    }
  })
})
