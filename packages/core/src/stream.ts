import { applyPatch, type PatchOp } from './patch'
import { isPlainObject } from './pointer'
import { emptySpec, type Spec } from './spec'

export interface StreamError {
  /** The line number in the stream, from 1. */
  line: number
  message: string
  source: string
}

export type StreamEvent =
  /** `line` is the line number of the patch in the stream, from 1. */
  | { type: 'patch'; op: PatchOp; line: number }
  | { type: 'text'; text: string }
  | ({ type: 'error' } & StreamError)

export interface SpecStreamOptions {
  /** The spec to start from. Default: an empty spec. */
  spec?: Spec
  /**
   * In mixed mode, a line that is not a patch is text for the user, so a model can write prose
   * and a spec in one reply. Without it, such a line is an error.
   */
  mixed?: boolean
}

export interface SpecStream {
  /** The spec after the patches so far. Each patch makes a new object. */
  readonly spec: Spec
  readonly errors: readonly StreamError[]
  readonly done: boolean
  /** Adds a chunk of the stream, and returns what the complete lines in it did. */
  push(chunk: string): StreamEvent[]
  /** Ends the stream. A last line with no newline applies now. */
  end(): StreamEvent[]
}

const FENCE = /^\s*```[\w-]*\s*$/
const PATCH_START = /^\s*\{\s*"op"\s*:/

/** True for a document with the shape of a spec. */
export function isSpec(doc: unknown): doc is Spec {
  return (
    isPlainObject(doc) &&
    (doc.root === null || typeof doc.root === 'string') &&
    isPlainObject(doc.elements) &&
    isPlainObject(doc.state)
  )
}

function parsePatch(source: string): PatchOp | undefined {
  let value: unknown
  try {
    value = JSON.parse(source)
  } catch {
    return undefined
  }
  return isPlainObject(value) && typeof value.op === 'string' ? (value as PatchOp) : undefined
}

/**
 * Compiles a stream of JSONL RFC 6902 patches to a spec. A bad line never stops the stream: it
 * becomes an error event, and the spec stays as it was.
 */
export function createSpecStream(options: SpecStreamOptions = {}): SpecStream {
  const mixed = options.mixed ?? false
  const errors: StreamError[] = []
  let spec = options.spec ?? emptySpec()
  let buffer = ''
  let line = 0
  let done = false
  // Mixed mode: the part of the current line that already went out as text.
  let textLineOpen = false
  // Mixed mode: a fence line that waits for the next line. A fence around patches is dropped.
  let heldFence: string | null = null
  let inPatchFence = false

  function fail(events: StreamEvent[], message: string, source: string) {
    const error = { line, message, source }
    errors.push(error)
    events.push({ type: 'error', ...error })
  }

  function applyLine(events: StreamEvent[], source: string, op: PatchOp) {
    try {
      const next = applyPatch(spec, op)
      if (!isSpec(next)) throw new Error('The patch makes a document that is not a spec')
      spec = next
      events.push({ type: 'patch', op, line })
    } catch (error) {
      fail(events, (error as Error).message, source)
    }
  }

  function releaseFence(events: StreamEvent[]) {
    if (heldFence !== null) events.push({ type: 'text', text: heldFence })
    heldFence = null
  }

  function completePlain(events: StreamEvent[], source: string, op: PatchOp | undefined) {
    if (source.trim() === '' || FENCE.test(source)) return
    if (op) applyLine(events, source, op)
    else fail(events, 'The line is not a JSON patch operation', source)
  }

  /** Mixed mode: a fence line. */
  function completeFence(events: StreamEvent[], text: string) {
    if (inPatchFence) {
      inPatchFence = false
      return
    }
    releaseFence(events)
    heldFence = text
  }

  /**
   * Mixed mode: takes a blank line between a fence and its patches. The line waits with the
   * fence: it is text when no patch follows.
   */
  function holdBlank(source: string, newline: string): boolean {
    if (source.trim() !== '' || (heldFence === null && !inPatchFence)) return false
    if (heldFence !== null) heldFence += source + newline
    return true
  }

  function completeMixed(
    events: StreamEvent[],
    { source, newline }: { source: string; newline: string },
    op: PatchOp | undefined,
  ) {
    if (op) {
      if (heldFence !== null) inPatchFence = true
      heldFence = null
      applyLine(events, source, op)
    } else if (PATCH_START.test(source)) {
      fail(events, 'The line is not a JSON patch operation', source)
    } else if (FENCE.test(source)) {
      completeFence(events, source + newline)
    } else if (!holdBlank(source, newline)) {
      releaseFence(events)
      events.push({ type: 'text', text: source + newline })
    }
  }

  function completeLine(events: StreamEvent[], raw: string, newline: string) {
    line++
    const source = raw.replace(/\r$/, '')

    if (textLineOpen) {
      textLineOpen = false
      events.push({ type: 'text', text: source + newline })
      return
    }
    const op = source.trim().startsWith('{') ? parsePatch(source) : undefined
    if (mixed) completeMixed(events, { source, newline }, op)
    else completePlain(events, source, op)
  }

  /** Mixed mode: sends the start of a line as text when the line cannot be a patch or a fence. */
  function flushPartialText(events: StreamEvent[]) {
    if (!mixed || buffer === '') return
    const start = buffer.trimStart()
    if (!textLineOpen && (start === '' || start.startsWith('{') || start.startsWith('`'))) return
    releaseFence(events)
    textLineOpen = true
    events.push({ type: 'text', text: buffer })
    buffer = ''
  }

  return {
    get spec() {
      return spec
    },
    get errors() {
      return errors
    },
    get done() {
      return done
    },
    push(chunk) {
      const events: StreamEvent[] = []
      if (done) return events
      buffer += chunk
      let newline = buffer.indexOf('\n')
      while (newline !== -1) {
        const raw = buffer.slice(0, newline)
        buffer = buffer.slice(newline + 1)
        completeLine(events, raw, '\n')
        newline = buffer.indexOf('\n')
      }
      flushPartialText(events)
      return events
    },
    end() {
      const events: StreamEvent[] = []
      if (done) return events
      if (buffer !== '') {
        const raw = buffer
        buffer = ''
        completeLine(events, raw, '')
      }
      releaseFence(events)
      done = true
      return events
    },
  }
}

/** Compiles a complete JSONL text. */
export function compileSpec(
  text: string,
  options: SpecStreamOptions = {},
): { spec: Spec; errors: StreamError[]; text: string } {
  const stream = createSpecStream(options)
  const events = [...stream.push(text), ...stream.end()]
  return {
    spec: stream.spec,
    errors: [...stream.errors],
    text: events.map(event => (event.type === 'text' ? event.text : '')).join(''),
  }
}
