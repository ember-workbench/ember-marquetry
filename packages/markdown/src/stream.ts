import { parseLines, splitLines } from './blocks'
import type { Block, MarkdownOptions } from './types'

export interface MarkdownSnapshot {
  /** The blocks so far. A block that did not change keeps its identity. */
  blocks: Block[]
  done: boolean
}

export interface MarkdownStream {
  push(chunk: string): MarkdownSnapshot
  end(): MarkdownSnapshot
  /** The text after the last committed block. Only this text is parsed again. */
  readonly pending: string
}

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null

function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!isObject(a) || !isObject(b)) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every(key =>
    equal((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
  )
}

/**
 * Parses markdown while it streams.
 *
 * Only complete lines decide which blocks are final: a partial line can change how the lines
 * before it parse (`#` is a heading, `#tag` is text). In the complete lines, each block before
 * the last one is final, because later text can only change the last block. Each push parses
 * again only the text after the final blocks.
 */
export function createMarkdownStream(options: MarkdownOptions = {}): MarkdownStream {
  const committed: Block[] = []
  let pending = ''
  let last: Block[] = []
  let done = false

  const snapshot = (): MarkdownSnapshot => ({ blocks: [...committed, ...last], done })

  function commit() {
    const complete = pending.lastIndexOf('\n') + 1
    if (complete === 0) return
    const raw = pending.slice(0, complete).split('\n')
    const { blocks, starts } = parseLines(splitLines(pending.slice(0, complete)), options)
    if (blocks.length < 2) return
    // A block that did not change keeps the identity that the last snapshot gave it.
    for (const [index, block] of blocks.slice(0, -1).entries()) {
      committed.push(equal(block, last[index]) ? last[index]! : block)
    }
    // The offset of the first line of the last block, in the raw text.
    let offset = 0
    for (let line = 0; line < starts.at(-1)!; line++) offset += raw[line]!.length + 1
    pending = pending.slice(offset)
    last = last.slice(blocks.length - 1)
  }

  function parse() {
    commit()
    const previous = last
    last = parseLines(splitLines(pending), options).blocks.map((block, index) =>
      equal(block, previous[index]) ? previous[index]! : block,
    )
  }

  return {
    get pending() {
      return pending
    },
    push(chunk) {
      if (done) return snapshot()
      pending += chunk
      parse()
      return snapshot()
    },
    end() {
      done = true
      return snapshot()
    },
  }
}
