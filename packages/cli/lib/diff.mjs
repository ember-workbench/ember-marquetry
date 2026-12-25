/** A file's text with LF endings and one final newline, so neither counts as a change. */
export const normalize = text => text.replace(/\r\n/g, '\n').replace(/\n*$/, '\n')

const CONTEXT = 3

/** `lcs[i][j]`: the length of the longest common subsequence of `a` from `i` and `b` from `j`. */
function commonLengths(a, b) {
  const lcs = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
  return lcs
}

/** Every line as [' ' | '-' | '+', text, line in a, line in b]. */
function mergeLines(a, b) {
  const lcs = commonLengths(a, b)
  const nextOp = (i, j) => {
    if (i === a.length) return '+'
    if (j === b.length) return '-'
    if (a[i] === b[j]) return ' '
    // Removals before additions, as diff(1) prints them.
    return lcs[i + 1][j] >= lcs[i][j + 1] ? '-' : '+'
  }
  const lines = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    const op = nextOp(i, j)
    lines.push([op, op === '+' ? b[j] : a[i], i, j])
    if (op !== '+') i++
    if (op !== '-') j++
  }
  return lines
}

/** Divides the lines into hunks: each group of near changes, with its context. */
function divideHunks(lines) {
  const changed = lines.flatMap(([op], k) => (op === ' ' ? [] : [k]))
  const hunks = []
  for (let k = 0; k < changed.length;) {
    const start = Math.max(0, changed[k] - CONTEXT)
    let end = changed[k]
    while (k < changed.length && changed[k] <= end + 2 * CONTEXT) end = changed[k++]
    hunks.push(lines.slice(start, Math.min(lines.length - 1, end + CONTEXT) + 1))
  }
  return hunks
}

function formatHunk(hunk) {
  const aCount = hunk.filter(([op]) => op !== '+').length
  const bCount = hunk.filter(([op]) => op !== '-').length
  // An empty side starts at the line before it (`-0,0` for a new file), as diff(1) writes it.
  const aStart = hunk[0][2] + (aCount ? 1 : 0)
  const bStart = hunk[0][3] + (bCount ? 1 : 0)
  const text = hunk.map(([op, line]) => `${op}${line}\n`).join('')
  return `@@ -${aStart},${aCount} +${bStart},${bCount} @@\n${text}`
}

/**
 * A unified diff of `yours` against `theirs`, with three lines of context, or '' when they are
 * the same. A plain LCS over lines: component files are a few hundred lines at most.
 */
export function unifiedDiff(name, yours, theirs, label = 'new') {
  if (normalize(yours) === normalize(theirs)) return ''
  const a = yours === '' ? [] : normalize(yours).split('\n').slice(0, -1)
  const b = normalize(theirs).split('\n').slice(0, -1)
  const hunks = divideHunks(mergeLines(a, b)).map(formatHunk)
  return `--- ${name} (yours)\n+++ ${name} (${label})\n${hunks.join('')}`
}
