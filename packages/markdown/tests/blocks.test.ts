import { describe, expect, it } from 'vitest'
import { parseMarkdown, type Block } from '../src/index'

const text = (value: string) => ({ type: 'text' as const, text: value })
const para = (value: string): Block => ({ type: 'paragraph', children: [text(value)] })

describe('paragraphs and headings', () => {
  it('splits paragraphs at blank lines, and keeps soft line breaks', () => {
    expect(parseMarkdown('one\ntwo\n\nthree')).toEqual([para('one\ntwo'), para('three')])
  })

  it('reads ATX headings, and removes the closing hashes', () => {
    expect(parseMarkdown('# One\n### Three ###\n####### Seven')).toEqual([
      { type: 'heading', level: 1, children: [text('One')] },
      { type: 'heading', level: 3, children: [text('Three')] },
      para('####### Seven'),
    ])
  })

  it('needs a space after the hashes', () => {
    expect(parseMarkdown('#tag')).toEqual([para('#tag')])
  })

  it('reads setext headings', () => {
    expect(parseMarkdown('Title\n=====\nSub\n---')).toEqual([
      { type: 'heading', level: 1, children: [text('Title')] },
      { type: 'heading', level: 2, children: [text('Sub')] },
    ])
  })

  it('lets a heading, a fence, a rule and a quote interrupt a paragraph', () => {
    expect(parseMarkdown('a\n# H\nb\n***\nc\n> q').map(block => block.type)).toEqual([
      'paragraph',
      'heading',
      'paragraph',
      'rule',
      'paragraph',
      'blockquote',
    ])
  })

  it('accepts CRLF line ends', () => {
    expect(parseMarkdown('# H\r\n\r\ntext\r\n')).toEqual([
      { type: 'heading', level: 1, children: [text('H')] },
      para('text'),
    ])
  })

  it('gives no blocks for empty text', () => {
    expect(parseMarkdown('')).toEqual([])
    expect(parseMarkdown('\n\n  \n')).toEqual([])
  })
})

describe('rules', () => {
  it('reads three or more of the same character', () => {
    expect(parseMarkdown('---\n\n* * *\n\n___')).toEqual([
      { type: 'rule' },
      { type: 'rule' },
      { type: 'rule' },
    ])
  })
})

describe('code', () => {
  it('reads a fenced block with its language', () => {
    expect(parseMarkdown('```ts\nconst a = 1\n\nconst b = 2\n```')).toEqual([
      { type: 'code', lang: 'ts', text: 'const a = 1\n\nconst b = 2', open: false },
    ])
  })

  it('keeps markdown in a code block as text', () => {
    expect(parseMarkdown('~~~\n# not a heading\n**x**\n~~~')).toEqual([
      { type: 'code', text: '# not a heading\n**x**', open: false },
    ])
  })

  it('needs a closing fence of the same character, at least as long', () => {
    expect(parseMarkdown('````\n```\nstill code\n````')).toEqual([
      { type: 'code', text: '```\nstill code', open: false },
    ])
  })

  it('marks a block with no closing fence as open', () => {
    expect(parseMarkdown('```js\nlet x')).toEqual([
      { type: 'code', lang: 'js', text: 'let x', open: true },
    ])
  })

  it('removes the indent of the fence from the code lines', () => {
    expect(parseMarkdown('  ```\n  a\n    b\n  ```')).toEqual([
      { type: 'code', text: 'a\n  b', open: false },
    ])
  })
})

describe('lists', () => {
  it('reads a tight bullet list', () => {
    expect(parseMarkdown('- one\n- two')).toEqual([
      {
        type: 'list',
        ordered: false,
        tight: true,
        items: [[para('one')], [para('two')]],
      },
    ])
  })

  it('reads an ordered list and its start number', () => {
    expect(parseMarkdown('3. c\n4. d')).toEqual([
      { type: 'list', ordered: true, start: 3, tight: true, items: [[para('c')], [para('d')]] },
    ])
  })

  it('marks a list with blank lines between items as loose', () => {
    expect(parseMarkdown('- one\n\n- two')).toMatchObject([{ type: 'list', tight: false }])
  })

  it('reads nested lists and more blocks in an item', () => {
    expect(parseMarkdown('- one\n  - inner\n- two\n\n  more')).toEqual([
      {
        type: 'list',
        ordered: false,
        tight: false,
        items: [
          [para('one'), { type: 'list', ordered: false, tight: true, items: [[para('inner')]] }],
          [para('two'), para('more')],
        ],
      },
    ])
  })

  it('continues the paragraph of an item with a lazy line', () => {
    expect(parseMarkdown('- one\ncontinued')).toEqual([
      { type: 'list', ordered: false, tight: true, items: [[para('one\ncontinued')]] },
    ])
  })

  it('starts a new list when the marker changes', () => {
    expect(parseMarkdown('- a\n* b\n1. c').map(block => block.type)).toEqual([
      'list',
      'list',
      'list',
    ])
  })

  it('ends the list at a line with no indent after a blank line', () => {
    expect(parseMarkdown('- a\n\nafter')).toEqual([
      { type: 'list', ordered: false, tight: true, items: [[para('a')]] },
      para('after'),
    ])
  })

  it('does not let an ordered list that starts with another number interrupt a paragraph', () => {
    expect(parseMarkdown('The year\n2026. was good')).toEqual([para('The year\n2026. was good')])
  })

  it('reads an empty item', () => {
    expect(parseMarkdown('-\n- b')).toEqual([
      { type: 'list', ordered: false, tight: true, items: [[], [para('b')]] },
    ])
  })
})

describe('block quotes', () => {
  it('parses the content of a quote as blocks', () => {
    expect(parseMarkdown('> # H\n> text\n>\n> - item')).toEqual([
      {
        type: 'blockquote',
        children: [
          { type: 'heading', level: 1, children: [text('H')] },
          para('text'),
          { type: 'list', ordered: false, tight: true, items: [[para('item')]] },
        ],
      },
    ])
  })

  it('continues a paragraph in a quote with a lazy line', () => {
    expect(parseMarkdown('> a\nb')).toEqual([{ type: 'blockquote', children: [para('a\nb')] }])
  })
})

describe('tables', () => {
  it('reads a table with alignment', () => {
    expect(parseMarkdown('| A | B | C |\n| :- | :-: | -: |\n| 1 | 2 | 3 |\n| x |')).toEqual([
      {
        type: 'table',
        align: ['start', 'center', 'end'],
        head: [[text('A')], [text('B')], [text('C')]],
        rows: [
          [[text('1')], [text('2')], [text('3')]],
          [[text('x')], [], []],
        ],
      },
    ])
  })

  it('reads a table with no outer pipes, and an escaped pipe in a cell', () => {
    expect(parseMarkdown('a | b\n--|--\n1 \\| 2 | 3')).toEqual([
      {
        type: 'table',
        align: [null, null],
        head: [[text('a')], [text('b')]],
        rows: [[[text('1 | 2')], [text('3')]]],
      },
    ])
  })

  it('ends at a blank line or another block, and reads a line with no pipe as a row', () => {
    expect(parseMarkdown('a | b\n-|-\n1\n# H')).toEqual([
      {
        type: 'table',
        align: [null, null],
        head: [[text('a')], [text('b')]],
        rows: [[[text('1')], []]],
      },
      { type: 'heading', level: 1, children: [text('H')] },
    ])
  })

  it('is a paragraph when the second line is not a delimiter row', () => {
    expect(parseMarkdown('a | b\nc | d')).toEqual([para('a | b\nc | d')])
  })

  it('is a paragraph when the delimiter row has another number of cells', () => {
    expect(parseMarkdown('a | b\n--|--|--')).toEqual([para('a | b\n--|--|--')])
  })
})

describe('HTML', () => {
  it('keeps HTML as text', () => {
    expect(parseMarkdown('<script>alert(1)</script>')).toEqual([para('<script>alert(1)</script>')])
  })
})

describe('deep nesting', () => {
  it('gives a paragraph for quotes nested deeper than the limit', () => {
    const blocks = parseMarkdown(`${'> '.repeat(40)}deep`)
    let block: Block | undefined = blocks[0]
    let depth = 0
    while (block?.type === 'blockquote') {
      block = block.children[0]
      depth++
    }
    expect(block?.type).toBe('paragraph')
    expect(depth).toBeLessThan(40)
  })
})

describe('the line after a list or a quote', () => {
  const list = (...items: Block[][]): Block => ({
    type: 'list',
    ordered: false,
    tight: true,
    items,
  })
  const code = (value: string): Block => ({ type: 'code', text: value, open: false })
  const heading = (value: string): Block => ({ type: 'heading', level: 1, children: [text(value)] })

  it('is not in an item that ends with a code block, a heading or a rule', () => {
    const after = para('after')
    expect(parseMarkdown('- a\n  ```\n  x\n  ```\nafter')).toEqual([
      list([para('a'), code('x')]),
      after,
    ])
    expect(parseMarkdown('- # H\nafter')).toEqual([list([heading('H')]), after])
    expect(parseMarkdown('- a\n  ===\nafter')).toEqual([list([heading('a')]), after])
    expect(parseMarkdown('- a\n  ***\nafter')).toEqual([list([para('a'), { type: 'rule' }]), after])
    expect(parseMarkdown('- - # H\nafter')).toEqual([list([list([heading('H')])]), after])
  })

  it('is not in a quote that ends with a code block or a heading', () => {
    const quote = (...children: Block[]): Block => ({ type: 'blockquote', children })
    expect(parseMarkdown('> # H\nafter')).toEqual([quote(heading('H')), para('after')])
    expect(parseMarkdown('> ```\n> x\n> ```\nafter')).toEqual([quote(code('x')), para('after')])
    expect(parseMarkdown('> ```\n> x\nafter')).toEqual([
      quote({ type: 'code', text: 'x', open: true }),
      para('after'),
    ])
    expect(parseMarkdown('> > ```\n> > x\n> > ```\nafter')).toEqual([
      quote(quote(code('x'))),
      para('after'),
    ])
  })

  it('is not in an item or a quote when a line of "=" made a heading', () => {
    expect(parseMarkdown('- a\n===\nafter')).toEqual([list([heading('a')]), para('after')])
    expect(parseMarkdown('> a\n===\nafter')).toEqual([
      { type: 'blockquote', children: [heading('a')] },
      para('after'),
    ])
  })

  it('continues the paragraph of a nested list or quote', () => {
    expect(parseMarkdown('- a\n  - b\nlazy')).toEqual([list([para('a'), list([para('b\nlazy')])])])
    expect(parseMarkdown('- > b\nlazy')).toEqual([
      list([{ type: 'blockquote', children: [para('b\nlazy')] }]),
    ])
  })

  it('stays in an open code block of an item, because models often leave out the indent', () => {
    expect(parseMarkdown('- a\n  ```\nx\n  ```\n- b')).toEqual([
      list([para('a'), code('x')], [para('b')]),
    ])
  })
})

describe('a rule between the items of a list', () => {
  it('ends the list, also when its first character is the marker of the list', () => {
    const items = (value: string): Block => ({
      type: 'list',
      ordered: false,
      tight: true,
      items: [[para(value)]],
    })
    expect(parseMarkdown('* a\n* * *\n* b')).toEqual([items('a'), { type: 'rule' }, items('b')])
    expect(parseMarkdown('- a\n- - -\n- b')).toEqual([items('a'), { type: 'rule' }, items('b')])
  })
})
