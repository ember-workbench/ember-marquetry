import { describe, expect, it } from 'vitest'
import { compileSpec, createSpecStream, emptySpec } from '../src/index'

const line = (o: unknown) => JSON.stringify(o) + '\n'

describe('createSpecStream', () => {
  it('starts with an empty spec', () => {
    expect(createSpecStream().spec).toEqual(emptySpec())
    expect(emptySpec()).toEqual({ root: null, elements: {}, state: {} })
  })

  it('applies one patch for each complete line', () => {
    const s = createSpecStream()
    const events = s.push(
      line({ op: 'add', path: '/root', value: 'a' }) +
        line({ op: 'add', path: '/elements/a', value: { type: 'Text', props: { text: 'Hi' } } }),
    )
    expect(events.map(e => e.type)).toEqual(['patch', 'patch'])
    expect(s.spec.root).toBe('a')
    expect(s.spec.elements.a).toEqual({ type: 'Text', props: { text: 'Hi' } })
  })

  it('keeps a partial line until the rest arrives', () => {
    const s = createSpecStream()
    const text = line({ op: 'add', path: '/root', value: 'a' })
    expect(s.push(text.slice(0, 10))).toEqual([])
    expect(s.spec.root).toBeNull()
    expect(s.push(text.slice(10))).toHaveLength(1)
    expect(s.spec.root).toBe('a')
  })

  it('applies the last line at end() when it has no newline', () => {
    const s = createSpecStream()
    s.push(JSON.stringify({ op: 'add', path: '/root', value: 'a' }))
    expect(s.spec.root).toBeNull()
    expect(s.end()).toHaveLength(1)
    expect(s.spec.root).toBe('a')
    expect(s.done).toBe(true)
  })

  it('ignores blank lines, CRLF and code fences', () => {
    const s = createSpecStream()
    const events = s.push(
      '```jsonl\r\n\r\n' + JSON.stringify({ op: 'add', path: '/root', value: 'a' }) + '\r\n```\n',
    )
    expect(events.map(e => e.type)).toEqual(['patch'])
    expect(s.errors).toEqual([])
  })

  it('reports a line that is not JSON, and continues', () => {
    const s = createSpecStream()
    const events = s.push('{"op":"add","path":\n' + line({ op: 'add', path: '/root', value: 'a' }))
    expect(events.map(e => e.type)).toEqual(['error', 'patch'])
    expect(s.errors).toHaveLength(1)
    expect(s.errors[0]).toMatchObject({ line: 1 })
    expect(s.spec.root).toBe('a')
  })

  it('reports a patch that cannot apply, and keeps the spec as it was', () => {
    const s = createSpecStream()
    s.push(line({ op: 'add', path: '/root', value: 'a' }))
    const before = s.spec
    const events = s.push(line({ op: 'remove', path: '/elements/none' }))
    expect(events[0]).toMatchObject({ type: 'error', line: 2 })
    expect(s.spec).toBe(before)
  })

  it('refuses a patch that makes the document not a spec', () => {
    const s = createSpecStream()
    const events = s.push(line({ op: 'replace', path: '/elements', value: 'nope' }))
    expect(events[0]).toMatchObject({ type: 'error' })
    expect(s.spec.elements).toEqual({})
  })

  it('gives each element a new identity only when a patch changes it', () => {
    const s = createSpecStream()
    s.push(
      line({ op: 'add', path: '/elements/a', value: { type: 'Text', props: { text: 'A' } } }) +
        line({ op: 'add', path: '/elements/b', value: { type: 'Text', props: { text: 'B' } } }),
    )
    const { a, b } = s.spec.elements
    s.push(line({ op: 'replace', path: '/elements/b/props/text', value: 'B2' }))
    expect(s.spec.elements.a).toBe(a)
    expect(s.spec.elements.b).not.toBe(b)
  })

  it('gives the line number of each patch', () => {
    const s = createSpecStream()
    const events = s.push(
      line({ op: 'add', path: '/root', value: 'a' }) +
        'bad\n\n' +
        line({ op: 'add', path: '/state/n', value: 1 }),
    )
    expect(events.flatMap(event => (event.type === 'patch' ? [event.line] : []))).toEqual([1, 4])
  })

  it('in mixed mode, gives the lines that are not patches as text', () => {
    const s = createSpecStream({ mixed: true })
    const events = s.push(
      'Here is your dashboard.\n' + line({ op: 'add', path: '/root', value: 'a' }) + 'Done.\n',
    )
    expect(events).toEqual([
      { type: 'text', text: 'Here is your dashboard.\n' },
      { type: 'patch', op: { op: 'add', path: '/root', value: 'a' }, line: 2 },
      { type: 'text', text: 'Done.\n' },
    ])
  })

  it('in mixed mode, gives partial text immediately when the line cannot be a patch', () => {
    const s = createSpecStream({ mixed: true })
    expect(s.push('Hel')).toEqual([{ type: 'text', text: 'Hel' }])
    expect(s.push('lo\n')).toEqual([{ type: 'text', text: 'lo\n' }])
    expect(s.push('{"op":"add","pa')).toEqual([])
  })

  it('in mixed mode, drops a fence around patches, and keeps a code block with its blank lines', () => {
    const patch = line({ op: 'add', path: '/root', value: 'a' })
    const text = (input: string) => compileSpec(input, { mixed: true })
    expect(text('```jsonl\n\n' + patch + '\n```\nDone.\n')).toMatchObject({
      spec: { root: 'a' },
      errors: [],
      text: 'Done.\n',
    })
    expect(text('```js\n\nlet a\n\nlet b\n```\n').text).toBe('```js\n\nlet a\n\nlet b\n```\n')
    expect(text('```\n\n').text).toBe('```\n\n')
  })

  it('starts from a spec that the caller gives', () => {
    const s = createSpecStream({ spec: { root: 'a', elements: {}, state: { n: 1 } } })
    s.push(line({ op: 'replace', path: '/state/n', value: 2 }))
    expect(s.spec.state).toEqual({ n: 2 })
  })

  it('ignores chunks after end()', () => {
    const s = createSpecStream()
    s.end()
    expect(s.push(line({ op: 'add', path: '/root', value: 'a' }))).toEqual([])
    expect(s.spec.root).toBeNull()
  })
})

describe('compileSpec', () => {
  it('compiles a complete JSONL text to a spec and its errors', () => {
    const { spec, errors } = compileSpec(
      line({ op: 'add', path: '/root', value: 'a' }) + 'garbage {\n',
    )
    expect(spec.root).toBe('a')
    expect(errors).toHaveLength(1)
  })
})
