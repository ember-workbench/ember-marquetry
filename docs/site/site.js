// The behaviour of the Marquetry site. The page is static HTML. Two parts respond: the Copy button
// of the install command, and the recorded model stream. The stream types the prompt, then applies
// each JSON patch and builds the interface again, as <Render> does in an app. It makes each node
// with DOM methods, and it never parses HTML. With reduced motion, it shows the result at once.

for (const button of document.querySelectorAll('[data-copy]')) {
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(
        document.getElementById(button.dataset.copy).textContent.trim(),
      )
      button.textContent = 'Copied'
    } catch {
      button.textContent = 'Not copied'
    }
    setTimeout(() => (button.textContent = 'Copy'), 1500)
  })
}

// ---- the recorded stream -------------------------------------------------------------------

const SVG = 'http://www.w3.org/2000/svg'

/** Makes an element with classes, attributes and children. Text goes in as text, never HTML. */
function h(tag, attributes = {}, children = []) {
  const element = document.createElement(tag)
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value)
  for (const child of children) {
    element.append(typeof child === 'string' ? document.createTextNode(child) : child)
  }
  return element
}

function svg(tag, attributes = {}) {
  const element = document.createElementNS(SVG, tag)
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value)
  return element
}

/** A JSON Pointer as its keys (RFC 6901). */
const keys = pointer =>
  pointer
    .split('/')
    .slice(1)
    .map(key => key.replaceAll('~1', '/').replaceAll('~0', '~'))

/** The value at a pointer in the state. */
const get = (state, pointer) => keys(pointer).reduce((value, key) => value?.[key], state)

/** A literal prop, or the value of a `$state` expression. */
const value = (spec, prop) =>
  prop && typeof prop === 'object' && typeof prop.$state === 'string'
    ? get(spec.state, prop.$state)
    : prop

/** Applies an `add` or a `replace` operation. The recording has no other operation. */
function apply(spec, op) {
  if (op.op !== 'add' && op.op !== 'replace') return
  const path = keys(op.path)
  const last = path.pop()
  let target = spec
  for (const key of path) target = target[key] ??= {}
  target[last] = op.value
}

const color = name => `var(--${name})`

function legend(items) {
  return h(
    'ul',
    { class: 'hero-legend' },
    items.map(item => {
      const swatch = h('span', { class: 'hero-swatch', 'aria-hidden': 'true' })
      swatch.style.background = color(item.color)
      return h('li', {}, [swatch, item.label])
    }),
  )
}

/** One renderer for each type in the recording. Each gets the element, its props and children. */
const RENDERERS = {
  Stack: (props, children) => {
    const stack = h('div', { class: 'hero-stack' }, children)
    stack.style.gap = `${(props.gap ?? 4) * 0.25}rem`
    return stack
  },

  Card: (props, children) =>
    h('div', { class: 'jn-card', 'data-slot': 'card', 'data-size': 'sm' }, [
      h('div', { class: 'jn-card-header', 'data-slot': 'card-header' }, [
        h('div', { class: 'jn-card-title', 'data-slot': 'card-title' }, [props.title ?? '']),
        h('div', { class: 'jn-card-description', 'data-slot': 'card-description' }, [
          props.description ?? '',
        ]),
      ]),
      h('div', { class: 'jn-card-content', 'data-slot': 'card-content' }, children),
    ]),

  BarChart: (props, _children, spec) => {
    const data = value(spec, props.data) ?? []
    const series = props.series ?? []
    const max = Math.max(1, ...data.flatMap(row => series.map(item => Number(row[item.key]) || 0)))
    const width = 320
    const height = 150
    const band = width / Math.max(1, data.length)
    const bar = (band * 0.7) / Math.max(1, series.length)
    const chart = svg('svg', {
      viewBox: `0 0 ${width} ${height + 18}`,
      role: 'img',
      'aria-label': props.title ?? 'Bar chart',
      class: 'hero-chart',
    })
    data.forEach((row, index) => {
      series.forEach((item, position) => {
        const size = ((Number(row[item.key]) || 0) / max) * height
        const rect = svg('rect', {
          x: index * band + band * 0.15 + position * bar,
          y: height - size,
          width: bar - 2,
          height: size,
          rx: 2,
        })
        rect.style.fill = color(item.color)
        chart.append(rect)
      })
      const label = svg('text', { x: index * band + band / 2, y: height + 14 })
      label.textContent = String(row[props.xKey] ?? '').slice(0, 3)
      chart.append(label)
    })
    return h('figure', { class: 'hero-figure' }, [chart, ...(props.legend ? [legend(series)] : [])])
  },

  PieChart: (props, _children, spec) => {
    const data = value(spec, props.data) ?? []
    const categories = props.categories ?? []
    const total = data.reduce((sum, row) => sum + (Number(row[props.valueKey]) || 0), 0) || 1
    const radius = 40
    const length = 2 * Math.PI * radius
    const chart = svg('svg', {
      viewBox: '0 0 120 120',
      role: 'img',
      'aria-label': props.title ?? 'Pie chart',
      class: 'hero-chart hero-pie',
    })
    let offset = 0
    for (const row of data) {
      const slice = ((Number(row[props.valueKey]) || 0) / total) * length
      const category = categories.find(item => item.key === row[props.nameKey])
      const circle = svg('circle', {
        cx: 60,
        cy: 60,
        r: radius,
        fill: 'none',
        'stroke-width': props.donut ? 18 : 80,
        'stroke-dasharray': `${slice} ${length - slice}`,
        'stroke-dashoffset': -offset,
        transform: 'rotate(-90 60 60)',
      })
      circle.style.stroke = color(category?.color ?? 'chart-5')
      chart.append(circle)
      offset += slice
    }
    return h('figure', { class: 'hero-figure' }, [
      chart,
      ...(props.legend ? [legend(categories)] : []),
    ])
  },
}

/**
 * Renders an element of the spec and its children. An element that is not there yet is skipped.
 * An element that `shown` does not have yet gets `hero-new`, so it fades in.
 */
function render(spec, id, shown, seen = new Set()) {
  const element = spec.elements?.[id]
  const renderer = element && RENDERERS[element.type]
  if (!renderer || seen.has(id)) return null
  seen.add(id)
  const children = (element.children ?? [])
    .map(child => render(spec, child, shown, seen))
    .filter(Boolean)
  const node = renderer(element.props ?? {}, children, spec)
  node.setAttribute('data-element', id)
  if (!shown.has(id)) node.classList.add('hero-new')
  shown.add(id)
  return node
}

/** One patch of the stream as text, with a colour for each key, string and number. */
function patchLine(line) {
  const parts = line.split(/("(?:[^"\\]|\\.)*"(?=:)|"(?:[^"\\]|\\.)*"|\b(?:\d+|true|false)\b)/)
  return h('span', {}, [
    ...parts.map((part, index) => {
      if (index % 2 === 0) return part
      const key = part.startsWith('"') && parts[index + 1]?.startsWith(':')
      return h('i', { class: key ? 'f' : part.startsWith('"') ? 't' : 'n' }, [part])
    }),
    '\n',
  ])
}

const hero = document.getElementById('hero-demo')
const recordingSource = document.getElementById('hero-recording')

if (hero && recordingSource) {
  const recording = JSON.parse(recordingSource.textContent)
  const typed = document.getElementById('hero-typed')
  const stream = document.getElementById('hero-stream')
  const preview = document.getElementById('hero-preview')
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  const TYPE_MS = 25
  let timers = []

  const later = (ms, step) => timers.push(setTimeout(step, ms))

  function play() {
    for (const timer of timers) clearTimeout(timer)
    timers = []
    const spec = { root: null, elements: {}, state: {} }
    const lines = []
    const shown = new Set()
    let buffer = ''

    const push = text => {
      buffer += text
      const complete = buffer.split('\n')
      buffer = complete.pop()
      for (const line of complete.filter(line => line.trim() !== '')) {
        lines.push(line)
        apply(spec, JSON.parse(line))
      }
    }

    const show = () => {
      stream.replaceChildren(...lines.map(patchLine))
      const node = spec.root ? render(spec, spec.root, shown) : null
      preview.replaceChildren(...(node ? [node] : []))
    }

    const finish = () => {
      if (buffer.trim() !== '') push('\n')
      show()
      hero.dataset.state = 'done'
    }

    if (reduced.matches) {
      typed.textContent = recording.prompt
      for (const chunk of recording.chunks) push(chunk.text)
      finish()
      return
    }

    hero.dataset.state = 'typing'
    typed.textContent = ''
    stream.replaceChildren()
    preview.replaceChildren()
    const prompt = recording.prompt
    for (let index = 1; index <= prompt.length; index++) {
      later(index * TYPE_MS, () => (typed.textContent = prompt.slice(0, index)))
    }
    const start = prompt.length * TYPE_MS + 300
    later(start, () => (hero.dataset.state = 'streaming'))
    for (const chunk of recording.chunks) {
      later(start + chunk.at, () => {
        push(chunk.text)
        show()
      })
    }
    const end = recording.chunks.at(-1)?.at ?? 0
    later(start + end + 50, finish)
  }

  hero.querySelector('[data-hero-replay]')?.addEventListener('click', play)
  play()
}
