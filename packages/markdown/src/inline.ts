import { trimEndOf } from './trim'
import type { Inline, MarkdownOptions } from './types'
import { isRelativeUrl, isSafeUrl } from './url'

const PUNCTUATION = /[!-/:-@[-`{-~]/
const ALPHANUMERIC = /[\p{L}\p{N}]/u
const AUTOLINK = /^<([a-zA-Z][a-zA-Z0-9+.-]{1,31}:[^\s<>]*)>/
const BARE_URL = /^https?:\/\/[^\s<]+/

type Check = (url: string) => boolean
interface Checks {
  link: Check
  image: Check
}

/** Adds text, and joins it to the text node before it. */
function pushText(out: Inline[], text: string): void {
  if (text === '') return
  const last = out.at(-1)
  if (last?.type === 'text') last.text += text
  else out.push({ type: 'text', text })
}

function pushAll(out: Inline[], nodes: Inline[]): void {
  for (const node of nodes) {
    if (node.type === 'text') pushText(out, node.text)
    else out.push(node)
  }
}

/** The text of a list of nodes, with no markup. */
function plainText(nodes: Inline[]): string {
  return nodes
    .map(node => {
      if (node.type === 'text' || node.type === 'code') return node.text
      if (node.type === 'image') return node.alt
      if (node.type === 'break') return '\n'
      return plainText(node.children)
    })
    .join('')
}

function runLength(source: string, at: number, char: string): number {
  let end = at
  while (source[end] === char) end++
  return end - at
}

/** The first item of a sorted list that is at least `min`, or undefined. */
function firstFrom(list: readonly number[] | undefined, min: number): number | undefined {
  if (!list) return undefined
  let low = 0
  let high = list.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (list[middle]! < min) low = middle + 1
    else high = middle
  }
  return list[low]
}

/** True for a backslash that escapes the character after it. */
const isEscape = (source: string, at: number) =>
  source[at] === '\\' && PUNCTUATION.test(source[at + 1] ?? '')

/** Matches each "(" of a link destination to its ")". An escaped parenthesis does not count. */
function indexParens(source: string, parens: Map<number, number>): void {
  const open: number[] = []
  for (let at = 0; at < source.length; at++) {
    const char = source[at]
    if (isEscape(source, at)) at++
    else if (char === '(') open.push(at)
    else if (char === ')' && open.length > 0) {
      parens.set(open.pop()!, at)
    }
  }
}

function pushTo<K>(map: Map<K, number[]>, key: K, value: number): void {
  const list = map.get(key)
  if (list) list.push(value)
  else map.set(key, [value])
}

/**
 * The matches of one source, found in one pass, so that each look-up is fast. Without them, a
 * search from each opener to the end of the text is quadratic, and a long reply freezes the tab.
 */
class Tables {
  /** For each length, the start of each backtick run of that length. */
  readonly #runs = new Map<number, number[]>()
  /** The positions that the scan from the start reaches: escapes and code spans are skipped. */
  #onWalk = new Uint8Array(0)
  /** "[" to its "]". */
  readonly #brackets = new Map<number, number>()
  /** `char + length` to each run that can close emphasis. */
  readonly #closers = new Map<string, number[]>()
  /** "(" to its ")", in a link destination. */
  readonly #parens = new Map<number, number>()
  readonly #next = new Map<string, Int32Array>()

  constructor(readonly source: string) {
    this.#indexRuns()
    this.#walk()
    indexParens(this.source, this.#parens)
  }

  #indexRuns(): void {
    const { source } = this
    for (let at = 0; at < source.length;) {
      if (source[at] !== '`') {
        at++
        continue
      }
      const run = runLength(source, at, '`')
      pushTo(this.#runs, run, at)
      at += run
    }
  }

  /** One scan from the start. It skips escapes and code spans, and notes brackets and closers. */
  #walk(): void {
    const { source } = this
    this.#onWalk = new Uint8Array(source.length + 1)
    const open: number[] = []
    for (let at = 0; at < source.length;) {
      this.#onWalk[at] = 1
      const char = source[at]!
      if (char === '\\') {
        at += 2
      } else if (char === '`') {
        const span = this.codeSpanEnd(at)
        at = span ? span.end + span.length : at + runLength(source, at, '`')
      } else {
        this.#note(char, at, open)
        at++
      }
    }
  }

  /** Notes an opening or closing bracket, or a delimiter run that can close emphasis. */
  #note(char: string, at: number, open: number[]): void {
    if (char === '[') {
      open.push(at)
      return
    }
    if (char === ']') this.#closeBracket(at, open)
    else if ('*_~'.includes(char)) this.#noteRun(char, at)
  }

  #closeBracket(at: number, open: number[]): void {
    if (open.length > 0) this.#brackets.set(open.pop()!, at)
  }

  /** Only the first character of a run is noted. */
  #noteRun(char: string, at: number): void {
    if (!(this.#onWalk[at - 1] && this.source[at - 1] === char)) this.#noteCloser(char, at)
  }

  #noteCloser(char: string, at: number): void {
    const { source } = this
    const run = runLength(source, at, char)
    const before = source[at - 1] ?? ' '
    const after = source[at + run] ?? ' '
    if (!/\s/.test(before) && (char !== '_' || !ALPHANUMERIC.test(after))) {
      pushTo(this.#closers, char + run, at)
    }
  }

  /** The end of a code span that starts at `at`, or undefined. */
  codeSpanEnd(at: number): { end: number; length: number } | undefined {
    const length = runLength(this.source, at, '`')
    const end = firstFrom(this.#runs.get(length), at + length)
    return end === undefined ? undefined : { end, length }
  }

  /** The index of the "]" that closes the "[" at `at`, or -1. */
  closingBracket(at: number): number {
    return (this.#onWalk[at] && this.#brackets.get(at)) || -1
  }

  /** The index of the delimiter run that closes `marker`, from `from`, or -1. */
  closingDelimiter(from: number, marker: string): number {
    if (!this.#onWalk[from]) return -1
    return firstFrom(this.#closers.get(marker[0]! + marker.length), from + 1) ?? -1
  }

  /** The ")" that closes the "(" at `at`, or -1. */
  closingParen(at: number): number {
    return this.#parens.get(at) ?? -1
  }

  /** The first index from `from` where `test` is true for the character, or the length. */
  next(name: string, test: (char: string) => boolean, from: number): number {
    let table = this.#next.get(name)
    if (!table) {
      const source = this.source
      table = new Int32Array(source.length + 1)
      table[source.length] = source.length
      for (let at = source.length - 1; at >= 0; at--) {
        table[at] = test(source[at]!) ? at : table[at + 1]!
      }
      this.#next.set(name, table)
    }
    return from >= this.source.length ? this.source.length : table[from]!
  }
}

const isSpace = (char: string) => /\s/.test(char)
const notBlank = (char: string) => char !== ' ' && char !== '\n'

/** The index of `char` from `from`, or -1. */
function indexOf(tables: Tables, char: string, from: number): number {
  const at = tables.next(char, c => c === char, from)
  return at === tables.source.length ? -1 : at
}

type Target = { url: () => string; end: number }

/** A URL in "<" and ">", on one line. */
function angleUrl(tables: Tables, index: number): Target | undefined {
  const close = indexOf(tables, '>', index)
  if (close === -1) return undefined
  const line = indexOf(tables, '\n', index)
  if (line !== -1 && line < close) return undefined
  const from = index + 1
  return { url: () => tables.source.slice(from, close), end: close + 1 }
}

/** A URL with no space, that ends at a space or at the ")" of the destination. */
function plainUrl(tables: Tables, at: number, from: number): Target {
  const paren = tables.closingParen(at)
  const space = tables.next('space', isSpace, from)
  const end = paren === -1 ? space : Math.min(paren, space)
  return {
    url: () => tables.source.slice(from, end).replace(/\\([!-/:-@[-`{-~])/g, '$1'),
    end,
  }
}

/** The index after the title that starts at `index`, or -1 when it does not end. */
function skipTitle(tables: Tables, index: number): number {
  const quote = tables.source[index]
  if (quote !== '"' && quote !== "'" && quote !== '(') return index
  const close = indexOf(tables, quote === '(' ? ')' : quote, index + 1)
  return close === -1 ? -1 : tables.next('blank', notBlank, close + 1)
}

/** Reads `(url "title")` at `at`. Gives the URL and the index after ")". */
function destination(tables: Tables, at: number): { url: string; end: number } | undefined {
  const source = tables.source
  if (source[at] !== '(') return undefined
  const start = tables.next('blank', notBlank, at + 1)
  // The URL is read only when the destination is complete: a slice for each failed opener is
  // quadratic.
  const target = source[start] === '<' ? angleUrl(tables, start) : plainUrl(tables, at, start)
  if (!target) return undefined
  const index = skipTitle(tables, tables.next('blank', notBlank, target.end))
  return index !== -1 && source[index] === ')' ? { url: target.url(), end: index + 1 } : undefined
}

/** Nested emphasis and links deeper than this are text. The limit keeps the cost linear. */
const MAX_DEPTH = 16

/** A block with more characters shows as plain text. */
export const MAX_INLINE_LENGTH = 20_000

const AUTOLINK_AT = new RegExp(AUTOLINK.source.slice(1), 'y')
const BARE_URL_AT = new RegExp(BARE_URL.source.slice(1), 'y')

/** The state of one parse. A handler gives the next index, or undefined when it does not match. */
interface Scan {
  source: string
  checks: Checks
  depth: number
  tables: Tables
  out: Inline[]
}

type Handler = (scan: Scan, index: number) => number | undefined

function escape({ source, out }: Scan, index: number): number | undefined {
  if (source[index] !== '\\') return undefined
  const next = source[index + 1] ?? ''
  if (next === '\n') {
    out.push({ type: 'break' })
    return index + 2
  }
  if (PUNCTUATION.test(next)) {
    pushText(out, next)
    return index + 2
  }
  pushText(out, '\\')
  return index + 1
}

function lineEnd({ source, out }: Scan, index: number): number | undefined {
  if (source[index] !== '\n') return undefined
  const last = out.at(-1)
  const before = last?.type === 'text' ? last.text : ''
  const text = trimEndOf(before, ' ')
  if (last?.type === 'text') last.text = text
  if (before.length - text.length >= 2) {
    if (text === '') out.pop()
    out.push({ type: 'break' })
  } else pushText(out, '\n')
  return index + 1
}

/** True for the text of a code span with a space at each end that is not part of the code. */
const hasPadding = (text: string) =>
  text.length > 2 && text.startsWith(' ') && text.endsWith(' ') && text.trim() !== ''

function codeSpan({ source, tables, out }: Scan, index: number): number | undefined {
  if (source[index] !== '`') return undefined
  const span = tables.codeSpanEnd(index)
  if (!span) {
    const run = runLength(source, index, '`')
    pushText(out, '`'.repeat(run))
    return index + run
  }
  const text = source.slice(index + span.length, span.end).replace(/\n/g, ' ')
  out.push({ type: 'code', text: hasPadding(text) ? text.slice(1, -1) : text })
  return span.end + span.length
}

/** The nodes of a label, with the text of each link in it. HTML has no link in a link. */
function withoutLinks(nodes: Inline[]): Inline[] {
  const out: Inline[] = []
  for (const node of nodes) {
    if (node.type === 'link') pushAll(out, withoutLinks(node.children))
    else if ('children' in node) out.push({ ...node, children: withoutLinks(node.children) })
    else pushAll(out, [node])
  }
  return out
}

/** Adds a link or an image. A URL that a check refuses leaves the text of the label. */
function pushTarget(scan: Scan, image: boolean, target: { url: string; label: Inline[] }): void {
  const { out, checks } = scan
  const { url, label } = target
  if (image) {
    const alt = plainText(label)
    if (checks.link(url) && checks.image(url)) out.push({ type: 'image', src: url, alt })
    else pushText(out, alt)
  } else if (checks.link(url)) {
    out.push({ type: 'link', href: url, children: withoutLinks(label) })
  } else {
    pushAll(out, label)
  }
}

function bracket(scan: Scan, index: number): number | undefined {
  const { source, tables, checks, depth, out } = scan
  const char = source[index]!
  if (!(char === '[' || (char === '!' && source[index + 1] === '['))) return undefined
  const image = char === '!'
  const open = image ? index + 1 : index
  const close = tables.closingBracket(open)
  const target = close === -1 ? undefined : destination(tables, close + 1)
  if (!target) {
    pushText(out, char)
    return index + 1
  }
  const label = parse(source.slice(open + 1, close), checks, depth + 1)
  pushTarget(scan, image, { url: target.url, label })
  return target.end
}

function autolink({ source, checks, out }: Scan, index: number): number | undefined {
  if (source[index] !== '<') return undefined
  AUTOLINK_AT.lastIndex = index
  const match = AUTOLINK_AT.exec(source)
  if (!match || !checks.link(match[1]!)) return undefined
  out.push({ type: 'link', href: match[1]!, children: [{ type: 'text', text: match[1]! }] })
  return index + match[0].length
}

/** Removes the end of a bare URL that is punctuation, or a ")" with no "(". */
function trimUrl(raw: string): string {
  let url = trimEndOf(raw, '.,:;!?\'"')
  const opens = url.match(/\(/g)?.length ?? 0
  let closes = url.match(/\)/g)?.length ?? 0
  while (url.endsWith(')') && opens < closes) {
    url = url.slice(0, -1)
    closes--
  }
  return url
}

function bareUrl({ source, checks, out }: Scan, index: number): number | undefined {
  if (source[index] !== 'h' || ALPHANUMERIC.test(source[index - 1] ?? ' ')) return undefined
  BARE_URL_AT.lastIndex = index
  const match = BARE_URL_AT.exec(source)
  if (!match) return undefined
  const url = trimUrl(match[0])
  // A URL that the check refuses stays text, so the next "h" does not read it again.
  if (checks.link(url))
    out.push({ type: 'link', href: url, children: [{ type: 'text', text: url }] })
  else pushText(out, url)
  return index + url.length
}

/** True when the delimiter run at `index` can open emphasis. */
function opensEmphasis(source: string, index: number, marker: string): boolean {
  const after = source[index + marker.length] ?? ''
  const before = source[index - 1] ?? ' '
  return (
    runLength(source, index, source[index]!) === marker.length &&
    after !== '' &&
    !/\s/.test(after) &&
    (source[index] !== '_' || !ALPHANUMERIC.test(before))
  )
}

const EMPHASIS_TYPE: Record<string, 'delete' | 'strong' | 'emphasis'> = {
  '~~': 'delete',
  '**': 'strong',
  __: 'strong',
  '*': 'emphasis',
  _: 'emphasis',
}

function isDelimiterStart(source: string, index: number): boolean {
  const char = source[index]
  return char === '*' || char === '_' || (char === '~' && source[index + 1] === '~')
}

function emphasis(scan: Scan, index: number): number | undefined {
  const { source, tables, checks, depth, out } = scan
  const char = source[index]!
  if (!isDelimiterStart(source, index)) return undefined
  const run = runLength(source, index, char)
  const marker = char === '~' ? '~~' : char.repeat(run >= 2 ? 2 : 1)
  const close = opensEmphasis(source, index, marker)
    ? tables.closingDelimiter(index + marker.length, marker)
    : -1
  if (close === -1) {
    pushText(out, char.repeat(run))
    return index + run
  }
  const type = EMPHASIS_TYPE[marker]!
  const children = parse(source.slice(index + marker.length, close), checks, depth + 1)
  out.push({ type, children })
  return close + marker.length
}

const HANDLERS: readonly Handler[] = [
  escape,
  lineEnd,
  codeSpan,
  bracket,
  autolink,
  bareUrl,
  emphasis,
]

function parse(source: string, checks: Checks, depth: number): Inline[] {
  if (depth > MAX_DEPTH) return source === '' ? [] : [{ type: 'text', text: source }]
  const scan: Scan = { source, checks, depth, tables: new Tables(source), out: [] }
  let index = 0
  while (index < source.length) {
    let next: number | undefined
    for (const handler of HANDLERS) {
      next = handler(scan, index)
      if (next !== undefined) break
    }
    if (next === undefined) {
      pushText(scan.out, source[index]!)
      next = index + 1
    }
    index = next
  }
  return scan.out
}

/** Parses the inline markdown of one block. HTML stays text. */
export function parseInline(source: string, options: MarkdownOptions = {}): Inline[] {
  if (source.length > MAX_INLINE_LENGTH) return [{ type: 'text', text: source }]
  const checks = {
    link: options.isSafeUrl ?? isSafeUrl,
    image: options.isSafeImageUrl ?? isRelativeUrl,
  }
  return parse(source, checks, 0)
}
