import { describe, expect, it } from 'vitest'
import { isRelativeUrl, isSafeUrl, parseInline } from '../src/index'

const text = (value: string) => ({ type: 'text' as const, text: value })

describe('emphasis', () => {
  it('reads strong, emphasis and strikethrough', () => {
    expect(parseInline('a **b** *c* __d__ _e_ ~~f~~')).toEqual([
      text('a '),
      { type: 'strong', children: [text('b')] },
      text(' '),
      { type: 'emphasis', children: [text('c')] },
      text(' '),
      { type: 'strong', children: [text('d')] },
      text(' '),
      { type: 'emphasis', children: [text('e')] },
      text(' '),
      { type: 'delete', children: [text('f')] },
    ])
  })

  it('nests', () => {
    expect(parseInline('**a *b* c**')).toEqual([
      {
        type: 'strong',
        children: [text('a '), { type: 'emphasis', children: [text('b')] }, text(' c')],
      },
    ])
  })

  it('keeps a marker that has no closing marker as text', () => {
    expect(parseInline('a **b')).toEqual([text('a **b')])
    expect(parseInline('2 * 3 * 4')).toEqual([text('2 * 3 * 4')])
  })

  it('does not read underscores inside a word', () => {
    expect(parseInline('snake_case_name')).toEqual([text('snake_case_name')])
  })
})

describe('code spans', () => {
  it('reads a code span, and keeps markdown in it as text', () => {
    expect(parseInline('run `**x**` now')).toEqual([
      text('run '),
      { type: 'code', text: '**x**' },
      text(' now'),
    ])
  })

  it('matches the same number of backticks, and removes one space at each end', () => {
    expect(parseInline('`` a ` b ``')).toEqual([{ type: 'code', text: 'a ` b' }])
  })

  it('keeps backticks with no match as text', () => {
    expect(parseInline('a ` b')).toEqual([text('a ` b')])
  })
})

describe('links', () => {
  it('reads a link with a safe URL', () => {
    expect(parseInline('see [the *docs*](https://example.com/a "Title")')).toEqual([
      text('see '),
      {
        type: 'link',
        href: 'https://example.com/a',
        children: [text('the '), { type: 'emphasis', children: [text('docs')] }],
      },
    ])
  })

  it('reads a URL in angle brackets, and a relative URL', () => {
    expect(parseInline('[a](</x y>) [b](#top)')).toEqual([
      { type: 'link', href: '/x y', children: [text('a')] },
      text(' '),
      { type: 'link', href: '#top', children: [text('b')] },
    ])
  })

  it('makes a link with a URL that is not safe into its text', () => {
    expect(parseInline('[click](javascript:alert(1))')).toEqual([text('click')])
    expect(parseInline('[x](data:text/html,hi)')).toEqual([text('x')])
  })

  it('reads autolinks', () => {
    expect(parseInline('<https://a.dev> and https://b.dev/path.')).toEqual([
      { type: 'link', href: 'https://a.dev', children: [text('https://a.dev')] },
      text(' and '),
      { type: 'link', href: 'https://b.dev/path', children: [text('https://b.dev/path')] },
      text('.'),
    ])
  })

  it('keeps brackets with no link as text', () => {
    expect(parseInline('[a] [b](')).toEqual([text('[a] [b](')])
  })

  it('keeps a link in the label of a link as text, because HTML has no nested links', () => {
    const link = (href: string, ...children: unknown[]) => ({ type: 'link', href, children })
    expect(parseInline('[https://a.dev](https://b.dev)')).toEqual([
      link('https://b.dev', text('https://a.dev')),
    ])
    expect(parseInline('[x [y](/z) *<https://q.dev> `c`*](/k)')).toEqual([
      link('/k', text('x y '), {
        type: 'emphasis',
        children: [text('https://q.dev '), { type: 'code', text: 'c' }],
      }),
    ])
    // With no link around them, the links stay.
    expect(parseInline('[https://a.dev](javascript:x)')).toEqual([
      link('https://a.dev', text('https://a.dev')),
    ])
  })

  it('uses the URL check of the caller', () => {
    const only = (href: string) => href.startsWith('https://ok.dev/')
    expect(parseInline('[a](https://ok.dev/x) [b](https://no.dev)', { isSafeUrl: only })).toEqual([
      { type: 'link', href: 'https://ok.dev/x', children: [text('a')] },
      text(' b'),
    ])
  })
})

describe('images', () => {
  // The browser loads an image with no click. An image from any host sends the reader's IP
  // address and the URL (which can hold data) to that host.
  it('reads an image with a relative URL, and by default refuses an absolute URL', () => {
    expect(parseInline('![A cat](/img/cat.png)')).toEqual([
      { type: 'image', src: '/img/cat.png', alt: 'A cat' },
    ])
    expect(parseInline('![x](https://attacker.example/?d=secret)')).toEqual([text('x')])
    expect(parseInline('![x](//attacker.example/a.png)')).toEqual([text('x')])
  })

  it('reads an image from a host that isSafeImageUrl permits', () => {
    const isSafeImageUrl = (url: string) => url.startsWith('https://img.dev/')
    expect(parseInline('![A cat](https://img.dev/cat.png)', { isSafeImageUrl })).toEqual([
      { type: 'image', src: 'https://img.dev/cat.png', alt: 'A cat' },
    ])
  })

  it('applies isSafeUrl to an image too', () => {
    const options = { isSafeImageUrl: () => true, isSafeUrl: () => false }
    expect(parseInline('![A cat](https://img.dev/cat.png)', options)).toEqual([text('A cat')])
  })

  it('makes an image with a URL that is not safe into its alt text', () => {
    expect(parseInline('![A cat](javascript:x)')).toEqual([text('A cat')])
  })
})

describe('isRelativeUrl', () => {
  it('permits a path, a query and a fragment', () => {
    for (const url of ['/a.png', 'a.png', './a.png', '../a.png', '?x=1', '#top', 'a/b:c.png']) {
      expect(isRelativeUrl(url), url).toBe(true)
    }
  })

  it('refuses a URL with a scheme or a host', () => {
    for (const url of [
      'https://a.example/x.png',
      '//a.example/x.png',
      '/\\a.example/x.png',
      '\\\\a.example/x.png',
      ' //a.example',
      'data:image/png;base64,xx',
      'javascript:x',
      'java\tscript:x',
      '',
    ]) {
      expect(isRelativeUrl(url), JSON.stringify(url)).toBe(false)
    }
  })
})

describe('escapes and breaks', () => {
  it('reads backslash escapes', () => {
    expect(parseInline('\\*not\\* \\[x]')).toEqual([text('*not* [x]')])
  })

  it('reads hard breaks', () => {
    expect(parseInline('a  \nb\\\nc')).toEqual([
      text('a'),
      { type: 'break' },
      text('b'),
      { type: 'break' },
      text('c'),
    ])
  })

  it('gives no empty text node before a hard break', () => {
    expect(parseInline('`a`  \nb')).toEqual([
      { type: 'code', text: 'a' },
      { type: 'break' },
      text('b'),
    ])
  })

  it('keeps HTML as text', () => {
    expect(parseInline('<b onclick="x">hi</b>')).toEqual([text('<b onclick="x">hi</b>')])
  })
})

describe('isSafeUrl', () => {
  it('accepts http, https, mailto, tel and relative URLs', () => {
    for (const url of [
      'https://a.dev',
      'http://a.dev',
      'mailto:a@b.dev',
      'tel:+1555',
      '/path',
      './x',
      '../x',
      '#id',
      '?q=1',
      'page.html',
    ]) {
      expect(isSafeUrl(url), url).toBe(true)
    }
  })

  it('refuses other schemes, also when control characters hide them', () => {
    for (const url of [
      'javascript:alert(1)',
      'JAVASCRIPT:alert(1)',
      'java\tscript:alert(1)',
      ' javascript:alert(1)',
      'vbscript:x',
      'data:text/html,x',
      'file:///etc/passwd',
      'jav&#x61;script:x',
    ]) {
      expect(isSafeUrl(url), JSON.stringify(url)).toBe(false)
    }
  })
})

describe('link destinations and bare URLs', () => {
  it('reads a title in each quote form, and refuses a title that does not end', () => {
    const link = (href: string) => [{ type: 'link', href, children: [text('a')] }]
    expect(parseInline('[a](/x "t")')).toEqual(link('/x'))
    expect(parseInline("[a](/x 't')")).toEqual(link('/x'))
    expect(parseInline('[a](/x (t))')).toEqual(link('/x'))
    expect(parseInline('[a](/x "t)')).toEqual([text('[a](/x "t)')])
  })

  it('refuses an angle URL that has a line end, or does not end', () => {
    expect(parseInline('[a](<x\ny>)')).toEqual([text('[a](<x\ny>)')])
    expect(parseInline('[a](<x)')).toEqual([text('[a](<x)')])
  })

  it('removes end punctuation and an extra ")" from a bare URL', () => {
    expect(parseInline('see https://a.example/x).')).toEqual([
      text('see '),
      { type: 'link', href: 'https://a.example/x', children: [text('https://a.example/x')] },
      text(').'),
    ])
  })
})
