/**
 * The grammar of the free grid. Only a value that this file parses becomes CSS, and the CSS
 * text comes from the parsed parts, not from the text of the model.
 */

const SIZE = /^(?:(\d{1,5}(?:\.\d{1,3})?)(fr|px|rem|%)|(0)|(auto|min-content|max-content))$/
const MINMAX = /^minmax\(\s*([^\s,()]+)\s*,\s*([^\s,()]+)\s*\)$/
const AREA = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/

function parseSize(text: string): string | null {
  const match = SIZE.exec(text)
  if (!match) return null
  if (match[3]) return '0px'
  return match[4] ?? `${match[1]}${match[2]}`
}

/**
 * Parses one track size: `<n>fr`, `<n>px`, `<n>rem`, `<n>%`, `auto`, `min-content`,
 * `max-content`, or `minmax(a, b)` of those. Returns the CSS text, or `null` for a value that
 * is not in the grammar.
 */
export function parseTrack(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  const minmax = MINMAX.exec(text)
  if (!minmax) return parseSize(text)
  const min = parseSize(minmax[1]!)
  const max = parseSize(minmax[2]!)
  return min && max ? `minmax(${min}, ${max})` : null
}

/** True for the name of a grid area: an identifier, or `.` for an empty cell. */
export function isAreaName(value: unknown): value is string {
  return typeof value === 'string' && (value === '.' || AREA.test(value))
}

/**
 * Checks the rows of area names. Each row has the same number of cells, and each area is one
 * rectangle. Returns the problem, or `null` when the rows are valid.
 */
export function checkAreas(rows: unknown): string | null {
  if (!Array.isArray(rows) || rows.length === 0) return 'The areas need one row or more'
  const width = Array.isArray(rows[0]) ? rows[0].length : 0
  if (width === 0) return 'Each row needs one cell or more'
  const boxes = new Map<string, Box>()
  return addRows(boxes, rows, width) ?? findHole(rows as string[][], boxes)
}

/** Grows the boxes with each row. Returns the first problem, or `null`. */
function addRows(boxes: Map<string, Box>, rows: unknown[], width: number): string | null {
  for (const [y, row] of rows.entries()) {
    if (!Array.isArray(row) || row.length !== width) {
      return 'Each row needs the same number of cells'
    }
    const problem = addRow(boxes, row, y)
    if (problem) return problem
  }
  return null
}

interface Box {
  top: number
  bottom: number
  left: number
  right: number
}

/** Grows the box of each area of one row. Returns the problem, or `null`. */
function addRow(boxes: Map<string, Box>, row: unknown[], y: number): string | null {
  for (const [x, name] of row.entries()) {
    if (!isAreaName(name)) return `"${String(name)}" is not an area name`
    if (name === '.') continue
    const box = boxes.get(name)
    if (!box) boxes.set(name, { top: y, bottom: y, left: x, right: x })
    else {
      box.bottom = Math.max(box.bottom, y)
      box.left = Math.min(box.left, x)
      box.right = Math.max(box.right, x)
    }
  }
  return null
}

/** Finds a cell in the box of an area that has a different name. */
function findHole(rows: string[][], boxes: Map<string, Box>): string | null {
  for (const [name, box] of boxes) {
    for (let y = box.top; y <= box.bottom; y++) {
      for (let x = box.left; x <= box.right; x++) {
        if (rows[y]![x] !== name) return `The area "${name}" is not a rectangle`
      }
    }
  }
  return null
}

/** The names of the areas in valid rows, without the empty cell. */
export function areaNames(rows: readonly (readonly string[])[]): Set<string> {
  return new Set(rows.flat().filter(name => name !== '.'))
}

/** The value of `grid-template-areas` for valid rows. */
export function areasToCss(rows: readonly (readonly string[])[]): string {
  return rows.map(row => `"${row.join(' ')}"`).join(' ')
}
