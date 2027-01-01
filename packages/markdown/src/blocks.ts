import { parseInline } from './inline'
import { trimEndOf } from './trim'
import type { Align, Block, Inline, MarkdownOptions } from './types'

const FENCE = /^( {0,3})(`{3,}|~{3,})(.*)$/
const ATX = /^ {0,3}(#{1,6})(?:[ \t]|$)/
const RULE = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/
const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/
const QUOTE = /^ {0,3}> ?/
const LIST = /^( {0,3})([-*+]|(\d{1,9})([.)]))(?:([ \t]+)(.*))?$/
const DELIMITER_CELL = /^:?-+:?$/

/** The blocks of some lines, and the index of the first line of each block. */
export interface Parsed {
  blocks: Block[]
  starts: number[]
}

interface ListMarker {
  indent: number
  /** `-`, `*`, `+`, `.` or `)`. Two items of one list have the same kind. */
  kind: string
  ordered: boolean
  start: number
  /** The column where the content of the item starts. */
  content: number
  /** The first line of content. */
  first: string
}

const isBlank = (line: string) => line.trim() === ''

/** Block quotes and lists nested deeper than this are a paragraph. The limit keeps the stack. */
const MAX_DEPTH = 32

/**
 * The text of an ATX heading, or undefined. The text has no closing "#" sequence. A regular
 * expression with a lazy group is quadratic on a long line of spaces, so this is a loop.
 */
function atx(line: string): { level: number; text: string } | undefined {
  const match = ATX.exec(line)
  if (!match) return undefined
  let text = trimEndOf(line.slice(match[0].length - (match[0].endsWith('#') ? 0 : 1)), ' \t')
  const closing = /[ \t]#+$/.exec(text)
  if (closing) text = text.slice(0, closing.index)
  return { level: match[1]!.length, text: text.trim() }
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length
}

/**
 * The gap after a list marker, and the first line of content. More than four spaces after the
 * marker start an indented line in the item, and one space counts.
 */
function itemStart(spaces: string, rest: string): { gap: number; first: string } {
  if (rest.trim() === '') return { gap: 1, first: '' }
  return spaces.length > 4
    ? { gap: 1, first: spaces.slice(1) + rest }
    : { gap: spaces.length, first: rest }
}

function listMarker(line: string): ListMarker | undefined {
  const match = LIST.exec(line)
  if (!match) return undefined
  const indent = match[1]!.length
  const marker = match[2]!
  const ordered = match[3] !== undefined
  const { gap, first } = itemStart(match[5] ?? '', match[6] ?? '')
  return {
    indent,
    kind: ordered ? match[4]! : marker,
    ordered,
    start: ordered ? Number(match[3]) : 1,
    content: indent + marker.length + gap,
    first,
  }
}

function fenceOf(line: string) {
  const match = FENCE.exec(line)
  if (!match) return undefined
  const info = match[3]!.trim()
  // The info string of a backtick fence cannot hold a backtick.
  if (match[2]![0] === '`' && info.includes('`')) return undefined
  return { indent: match[1]!.length, char: match[2]![0]!, length: match[2]!.length, info }
}

type Fence = NonNullable<ReturnType<typeof fenceOf>>

const closingFence = (fence: Fence) =>
  new RegExp(`^ {0,3}\\${fence.char}{${fence.length},}[ \\t]*$`)

/** The end of the lines of a quote or an item: an open code block, a paragraph, or neither. */
interface Tail {
  close: RegExp | undefined
  paragraph: boolean
}

const NO_TAIL: Tail = { close: undefined, paragraph: false }

/** The text of a line with no markers of the quotes and the lists that start in it. */
function innermost(line: string, inCode: boolean): string {
  let text = line.trimStart()
  for (let depth = 0; depth < MAX_DEPTH; depth++) {
    const item = inCode || RULE.test(text) ? undefined : listMarker(text)
    if (QUOTE.test(text)) text = text.replace(QUOTE, '').trimStart()
    else if (item) text = item.first.trimStart()
    else break
  }
  return text
}

/** True when a line continues or starts a paragraph. A line of "=" after a paragraph does not. */
function isParagraphLine(text: string, afterParagraph: boolean): boolean {
  if (isBlank(text) || ATX.test(text) || RULE.test(text)) return false
  return !(afterParagraph && SETEXT.test(text))
}

/** The end after one more line. Only a paragraph continues in a line with no marker or indent. */
function follow(tail: Tail, line: string): Tail {
  const text = innermost(line, tail.close !== undefined)
  if (tail.close) return tail.close.test(text) ? NO_TAIL : tail
  const fence = fenceOf(text)
  return fence
    ? { close: closingFence(fence), paragraph: false }
    : { close: undefined, paragraph: isParagraphLine(text, tail.paragraph) }
}

const startsLeafOrQuote = (line: string) =>
  fenceOf(line) !== undefined || ATX.test(line) || RULE.test(line) || QUOTE.test(line)

/** True when the line starts a block that ends a paragraph. */
function interrupts(line: string): boolean {
  if (startsLeafOrQuote(line)) return true
  const marker = listMarker(line)
  // An empty item, or an ordered item that does not start at 1, cannot end a paragraph.
  return marker !== undefined && marker.first !== '' && (!marker.ordered || marker.start === 1)
}

/** The text of a table row with no pipe at its start and its end. */
function rowText(line: string): string {
  let text = line.trim()
  if (text.startsWith('|')) text = text.slice(1)
  if (text.endsWith('|') && !text.endsWith('\\|')) text = text.slice(0, -1)
  return text
}

/** The cells of a table row. An escaped pipe stays in the cell, and the inline parser reads it. */
function cells(line: string): string[] {
  const text = rowText(line)
  const out: string[] = []
  let cell = ''
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (char === '|') {
      out.push(cell.trim())
      cell = ''
      continue
    }
    const escaped = char === '\\' && text[index + 1] === '|'
    cell += escaped ? '\\|' : char
    if (escaped) index++
  }
  out.push(cell.trim())
  return out
}

function delimiterRow(line: string | undefined, count: number): Align[] | undefined {
  if (line === undefined || !line.includes('-')) return undefined
  const row = cells(line)
  if (row.length !== count || !row.every(cell => DELIMITER_CELL.test(cell))) return undefined
  return row.map(alignOf)
}

/** The alignment of a cell of the delimiter row, such as `:-:`. */
function alignOf(cell: string): Align {
  const start = cell.startsWith(':')
  if (cell.endsWith(':')) return start ? 'center' : 'end'
  return start ? 'start' : null
}

function paragraphText(lines: string[]): string {
  return lines
    .map(line => line.trimStart())
    .join('\n')
    .trimEnd()
}

/** A block that a reader found, and the index of the first line after it. */
interface Found {
  block: Block
  next: number
}

interface Context {
  lines: string[]
  options: MarkdownOptions
  depth: number
}

function fenceBlock(lines: string[], index: number, fence: Fence): Found {
  const close = closingFence(fence)
  const body: string[] = []
  let next = index + 1
  let open = true
  while (next < lines.length) {
    const current = lines[next]!
    next++
    if (close.test(current)) {
      open = false
      break
    }
    body.push(current.slice(Math.min(fence.indent, indentOf(current))))
  }
  const lang = fence.info.split(/\s+/)[0]
  const text = body.join('\n')
  return { block: lang ? { type: 'code', lang, text, open } : { type: 'code', text, open }, next }
}

function quoteBlock(ctx: Context, index: number): Found {
  const { lines } = ctx
  const inner: string[] = []
  let tail = NO_TAIL
  let next = index
  while (next < lines.length) {
    const current = lines[next]!
    if (QUOTE.test(current)) {
      const stripped = current.replace(QUOTE, '')
      inner.push(stripped)
      tail = follow(tail, stripped)
    } else if (tail.paragraph && !isBlank(current) && !interrupts(current)) {
      inner.push(current)
      tail = follow(tail, current)
    } else {
      break
    }
    next++
  }
  const children = parseLines(inner, ctx.options, ctx.depth + 1).blocks
  return { block: { type: 'blockquote', children }, next }
}

/** The lines of the item that is being read, and what the reader knows about the lines before. */
interface ItemState {
  item: string[]
  content: number
  previousBlank: boolean
  tail: Tail
}

function startItem({ first, content }: ListMarker): ItemState {
  return { item: [first], content, previousBlank: false, tail: follow(NO_TAIL, first) }
}

function listBlock(ctx: Context, index: number, marker: ListMarker): Found {
  const { lines } = ctx
  const items: Block[][] = []
  let loose = false
  let state = startItem(marker)

  const finish = () => {
    const { item } = state
    // Blank lines at the end belong to the list, not to the item.
    while (item.length > 1 && isBlank(item.at(-1)!)) item.pop()
    const parsed = parseLines(item, ctx.options, ctx.depth + 1)
    if (parsed.starts.some((first, position) => position > 0 && isBlank(item[first - 1] ?? ''))) {
      loose = true
    }
    items.push(parsed.blocks)
  }

  let next = index + 1
  while (next < lines.length) {
    const current = lines[next]!
    const step = stepItem(state, marker, current)
    if (step === 'stop') break
    if (step === 'sibling') {
      finish()
      if (state.previousBlank) loose = true
      state = startItem(listMarker(current)!)
    }
    next++
  }
  finish()
  const block: Block = marker.ordered
    ? { type: 'list', ordered: true, start: marker.start, tight: !loose, items }
    : { type: 'list', ordered: false, tight: !loose, items }
  return { block, next }
}

/** Adds a line to the item. */
function addLine(state: ItemState, line: string): 'line' {
  state.item.push(line)
  state.previousBlank = isBlank(line)
  state.tail = follow(state.tail, line)
  return 'line'
}

/**
 * True when a line with no indent continues the item. A line that cannot end a paragraph continues
 * the paragraph of the item. It also stays in an open code block, because models often leave out
 * the indent of the code.
 */
function continues({ previousBlank, tail }: ItemState, line: string): boolean {
  return !previousBlank && (tail.paragraph || tail.close !== undefined) && !interrupts(line)
}

/** True when the line starts the next item of the list. */
function isSibling(state: ItemState, marker: ListMarker, line: string): boolean {
  if (RULE.test(line)) return false
  const sibling = listMarker(line)
  return sibling !== undefined && sibling.kind === marker.kind && sibling.indent < state.content
}

/**
 * Adds one line to the item of a list. Gives "stop" when the line ends the list, "sibling" when it
 * starts the next item (the line is not added), and "line" in the other cases.
 */
function stepItem(
  state: ItemState,
  marker: ListMarker,
  current: string,
): 'stop' | 'sibling' | 'line' {
  if (isBlank(current)) return addLine(state, '')
  if (indentOf(current) >= state.content) return addLine(state, current.slice(state.content))
  if (isSibling(state, marker, current)) return 'sibling'
  return continues(state, current) ? addLine(state, current.trim()) : 'stop'
}

/** A table, when the line has a pipe and a delimiter row follows it. */
function tableBlock(ctx: Context, index: number): Found | undefined {
  const { lines } = ctx
  if (!lines[index]!.includes('|')) return undefined
  const inline = (text: string): Inline[] => parseInline(text, ctx.options)
  const head = cells(lines[index]!)
  const align = delimiterRow(lines[index + 1], head.length)
  if (!align) return undefined
  const rows: Inline[][][] = []
  let next = index + 2
  // As in GFM, the rows end at a blank line or at the start of another block. A row with no
  // pipe is a row too, so a later chunk of the line cannot move it out of the table.
  while (next < lines.length && !isBlank(lines[next]!) && !interrupts(lines[next]!)) {
    const row = cells(lines[next]!)
    rows.push(head.map((_, column) => inline(row[column] ?? '')))
    next++
  }
  return { block: { type: 'table', align, head: head.map(cell => inline(cell)), rows }, next }
}

function setextLevel(line: string): 1 | 2 | undefined {
  const match = SETEXT.exec(line)
  if (!match) return undefined
  return match[1]![0] === '=' ? 1 : 2
}

/** A paragraph, or a setext heading when a line of "=" or "-" follows it. */
function paragraphBlock(ctx: Context, index: number): Found {
  const { lines } = ctx
  const paragraph = [lines[index]!]
  let next = index + 1
  let level: 1 | 2 | undefined
  while (next < lines.length) {
    const current = lines[next]!
    level = setextLevel(current)
    if (level) {
      next++
      break
    }
    if (isBlank(current) || interrupts(current)) break
    paragraph.push(current)
    next++
  }
  const children = parseInline(paragraphText(paragraph), ctx.options)
  return {
    block: level ? { type: 'heading', level, children } : { type: 'paragraph', children },
    next,
  }
}

function headingBlock(ctx: Context, index: number): Found | undefined {
  const heading = atx(ctx.lines[index]!)
  if (!heading) return undefined
  const level = heading.level as 1 | 2 | 3 | 4 | 5 | 6
  const children = parseInline(heading.text, ctx.options)
  return { block: { type: 'heading', level, children }, next: index + 1 }
}

/** Reads the block that starts at `index`. A line that is not blank always gives a block. */
function readBlock(ctx: Context, index: number): Found {
  const line = ctx.lines[index]!
  const fence = fenceOf(line)
  if (fence) return fenceBlock(ctx.lines, index, fence)
  const heading = headingBlock(ctx, index)
  if (heading) return heading
  if (RULE.test(line)) return { block: { type: 'rule' }, next: index + 1 }
  if (QUOTE.test(line)) return quoteBlock(ctx, index)
  const marker = listMarker(line)
  if (marker) return listBlock(ctx, index, marker)
  return tableBlock(ctx, index) ?? paragraphBlock(ctx, index)
}

/** The lines as one paragraph, for a quote or a list that is too deep. */
function parseFlat(lines: string[], options: MarkdownOptions): Parsed {
  const text = paragraphText(lines.filter(line => !isBlank(line)))
  if (text === '') return { blocks: [], starts: [] }
  return { blocks: [{ type: 'paragraph', children: parseInline(text, options) }], starts: [0] }
}

/** Parses lines to blocks. */
export function parseLines(lines: string[], options: MarkdownOptions = {}, depth = 0): Parsed {
  if (depth > MAX_DEPTH) return parseFlat(lines, options)
  const blocks: Block[] = []
  const starts: number[] = []
  const ctx: Context = { lines, options, depth }
  let index = 0
  while (index < lines.length) {
    if (isBlank(lines[index]!)) {
      index++
      continue
    }
    const found = readBlock(ctx, index)
    blocks.push(found.block)
    starts.push(index)
    index = found.next
  }
  return { blocks, starts }
}

/** Splits text into lines, and removes the carriage return of a CRLF line end. */
export function splitLines(text: string): string[] {
  return text.split('\n').map(line => (line.endsWith('\r') ? line.slice(0, -1) : line))
}

/** Parses markdown to a tree of blocks. The tree holds no HTML. */
export function parseMarkdown(text: string, options: MarkdownOptions = {}): Block[] {
  return parseLines(splitLines(text), options).blocks
}
